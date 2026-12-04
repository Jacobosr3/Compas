using System.Text.RegularExpressions;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Compas.Api.Data;
using Compas.Api.Dtos;
using Compas.Api.Models;
using Microsoft.EntityFrameworkCore;

namespace Compas.Api.Services;

/// <summary>
/// Finanzas personales: cuentas, movimientos, categorías, presupuestos, recurrentes, deudas, inversiones,
/// patrimonio neto y el veredicto «¿me lo puedo permitir?». Todo se filtra por el usuario de la sesión (CompasDbContext).
/// </summary>
public class FinanceService
{
    public static readonly string[] AccountTypes = ["cash", "bank", "savings", "investment", "other"];
    /// <summary>Cuentas con dinero disponible para gastar.</summary>
    public static readonly string[] LiquidTypes = ["cash", "bank", "savings"];
    public static readonly string[] CategoryKinds = ["expense", "income"];
    public static readonly string[] RecurringKinds = ["expense", "income", "investment"];
    public static readonly string[] TransactionKinds = ["expense", "income", "transfer"];
    public static readonly string[] Frequencies = ["weekly", "monthly", "yearly"];
    public static readonly string[] HoldingKinds = ["stock", "fund", "etf", "crypto", "other"];

    private const long MaxCents = 1_000_000_000_00; // mil millones de euros: cualquier cifra mayor es un error de tecleo

    private readonly CompasDbContext _db;

    public FinanceService(CompasDbContext db) => _db = db;

    // ---------------- utilidades ----------------

    private static string D(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static DateTime ParseDate(string? text, string field) =>
        text is { Length: > 0 } && WorkoutService.TryParseDate(text, out var d)
            ? d.Date
            : throw new ArgumentException($"'{field}' debe tener el formato yyyy-MM-dd.");

    private static string Required(string? text, string field, int max)
    {
        var t = text?.Trim() ?? "";
        if (t.Length == 0) throw new ArgumentException($"'{field}' es obligatorio.");
        if (t.Length > max) throw new ArgumentException($"'{field}' admite como mucho {max} caracteres.");
        return t;
    }

    private static string? Optional(string? text, int max)
    {
        var t = text?.Trim();
        if (string.IsNullOrEmpty(t)) return null;
        return t.Length > max ? t[..max] : t;
    }

    private static string OneOf(string? value, string[] allowed, string field) =>
        value is not null && allowed.Contains(value) ? value : throw new ArgumentException($"'{field}' debe ser {string.Join(", ", allowed)}.");

    private static long Cents(long value, string field, bool allowNegative = false, bool allowZero = false)
    {
        if (!allowNegative && value < 0) throw new ArgumentException($"'{field}' no puede ser negativo.");
        if (!allowZero && value == 0) throw new ArgumentException($"'{field}' no puede ser 0.");
        if (Math.Abs(value) > MaxCents) throw new ArgumentException($"'{field}' es demasiado grande.");
        return value;
    }

    private static string Color(string? value, string fallback)
    {
        var c = value?.Trim();
        return c is { Length: 7 or 9 } && c[0] == '#' && c[1..].All(Uri.IsHexDigit) ? c : fallback;
    }

    private static DateTime MonthStart(DateTime d) => new(d.Year, d.Month, 1);

    /// <summary>Mismo día del mes que <paramref name="anchorDay"/>, o el último día si el mes es más corto.</summary>
    private static DateTime OnDay(int year, int month, int anchorDay) =>
        new(year, month, Math.Min(Math.Max(anchorDay, 1), DateTime.DaysInMonth(year, month)));

    internal static DateTime NextOccurrence(DateTime current, string frequency, int anchorDay) => frequency switch
    {
        "weekly" => current.AddDays(7),
        "yearly" => OnDay(current.Year + 1, current.Month, anchorDay),
        _ => OnDay(current.AddMonths(1).Year, current.AddMonths(1).Month, anchorDay),
    };

    internal static long MonthlyEquivalent(long amount, string frequency) => frequency switch
    {
        "weekly" => (long)Math.Round(amount * 52 / 12.0),
        "yearly" => (long)Math.Round(amount / 12.0),
        _ => amount,
    };

    /// <summary>Cuota mensual de un préstamo con sistema francés (cuota constante).</summary>
    internal static long LoanPayment(long principal, double annualRatePct, int months)
    {
        if (months <= 0) return principal;
        var r = annualRatePct / 100 / 12;
        if (r <= 0) return (long)Math.Ceiling(principal / (double)months);
        var payment = principal * r / (1 - Math.Pow(1 + r, -months));
        return (long)Math.Round(payment);
    }

    /// <summary>Meses que faltan para liquidar una deuda con esa cuota (null si la cuota no cubre los intereses).</summary>
    internal static int? MonthsLeft(long outstanding, double annualRatePct, long payment)
    {
        if (outstanding <= 0) return 0;
        if (payment <= 0) return null;
        var r = annualRatePct / 100 / 12;
        if (r <= 0) return (int)Math.Ceiling(outstanding / (double)payment);
        var interest = outstanding * r;
        if (payment <= interest) return null;
        var n = -Math.Log(1 - interest / payment) / Math.Log(1 + r);
        return (int)Math.Ceiling(n);
    }

    // ---------------- cuentas ----------------

    private record Flow(int AccountId, int? TransferAccountId, string Kind, long AmountCents, DateTime Date);

    private async Task<List<Flow>> FlowsAsync(CancellationToken ct) =>
        await _db.FinanceTransactions.AsNoTracking()
            .Select(t => new Flow(t.AccountId, t.TransferAccountId, t.Kind, t.AmountCents, t.Date))
            .ToListAsync(ct);

    /// <summary>Saldo de cada cuenta hasta una fecha (incluida), o hasta hoy si no se indica.</summary>
    private static Dictionary<int, long> Balances(IEnumerable<FinanceAccount> accounts, List<Flow> flows, DateTime? until = null)
    {
        var map = accounts.ToDictionary(a => a.Id, a => a.InitialBalanceCents);
        foreach (var f in flows)
        {
            if (until is { } u && f.Date > u) continue;
            if (map.ContainsKey(f.AccountId))
                map[f.AccountId] += f.Kind == "income" ? f.AmountCents : -f.AmountCents;
            if (f.Kind == "transfer" && f.TransferAccountId is { } to && map.ContainsKey(to))
                map[to] += f.AmountCents;
        }
        return map;
    }

    private static FinanceAccountDto ToDto(FinanceAccount a, long balance) =>
        new(a.Id, a.Name, a.Type, a.Currency, a.InitialBalanceCents, balance, a.Color, a.IsArchived, a.SortOrder);

    public async Task<List<FinanceAccountDto>> ListAccountsAsync(CancellationToken ct)
    {
        var accounts = await _db.FinanceAccounts.AsNoTracking().OrderBy(a => a.IsArchived).ThenBy(a => a.SortOrder).ThenBy(a => a.Name).ToListAsync(ct);
        var balances = Balances(accounts, await FlowsAsync(ct));
        return accounts.Select(a => ToDto(a, balances[a.Id])).ToList();
    }

    public async Task<FinanceAccountDto> SaveAccountAsync(int? id, FinanceAccountInput input, CancellationToken ct)
    {
        var name = Required(input.Name, "name", 100);
        var type = OneOf(input.Type, AccountTypes, "type");
        Cents(input.InitialBalanceCents, "initialBalanceCents", allowNegative: true, allowZero: true);
        FinanceAccount a;
        if (id is { } existing)
        {
            a = await _db.FinanceAccounts.FirstOrDefaultAsync(x => x.Id == existing, ct) ?? throw new KeyNotFoundException();
        }
        else
        {
            a = new FinanceAccount { SortOrder = await _db.FinanceAccounts.CountAsync(ct) };
            _db.FinanceAccounts.Add(a);
        }
        a.Name = name;
        a.Type = type;
        a.InitialBalanceCents = input.InitialBalanceCents;
        a.Color = Color(input.Color, a.Color);
        if (input.IsArchived is { } arch) a.IsArchived = arch;
        if (input.SortOrder is { } so) a.SortOrder = so;
        await _db.SaveChangesAsync(ct);
        var balances = Balances([a], await FlowsAsync(ct));
        return ToDto(a, balances[a.Id]);
    }

    /// <summary>Borra la cuenta y sus movimientos. Si es destino de transferencias de otras cuentas, no se puede: hay que archivarla.</summary>
    public async Task<bool> DeleteAccountAsync(int id, CancellationToken ct)
    {
        var a = await _db.FinanceAccounts.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (a is null) return false;
        if (await _db.FinanceTransactions.AnyAsync(t => t.TransferAccountId == id, ct))
            throw new ArgumentException("Esta cuenta recibe transferencias de otras cuentas. Archívala en lugar de borrarla.");
        _db.FinanceAccounts.Remove(a);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    // ---------------- categorías ----------------

    private static readonly (string Name, string Kind, string Color, string Emoji)[] DefaultCategories =
    [
        ("Supermercado", "expense", "#22c55e", "🛒"),
        ("Restaurantes", "expense", "#f97316", "🍽️"),
        ("Transporte", "expense", "#3b82f6", "🚌"),
        ("Casa", "expense", "#a855f7", "🏠"),
        ("Facturas", "expense", "#eab308", "💡"),
        ("Suscripciones", "expense", "#ec4899", "🔁"),
        ("Ocio", "expense", "#06b6d4", "🎉"),
        ("Salud", "expense", "#ef4444", "🩺"),
        ("Ropa", "expense", "#f43f5e", "👕"),
        ("Otros gastos", "expense", "#94a3b8", "📦"),
        ("Nómina", "income", "#10b981", "💼"),
        ("Otros ingresos", "income", "#14b8a6", "💶"),
    ];

    /// <summary>La primera vez crea unas categorías de partida para no empezar con la lista vacía.</summary>
    private async Task EnsureCategoriesAsync(CancellationToken ct)
    {
        if (await _db.FinanceCategories.AnyAsync(ct)) return;
        foreach (var c in DefaultCategories)
            _db.FinanceCategories.Add(new FinanceCategory { Name = c.Name, Kind = c.Kind, Color = c.Color, Emoji = c.Emoji });
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Otra petición simultánea ya las creó (índice único usuario + tipo + nombre).
            _db.ChangeTracker.Clear();
        }
    }

    private static FinanceCategoryDto ToDto(FinanceCategory c) => new(c.Id, c.Name, c.Kind, c.Color, c.Emoji, c.IsArchived);

    public async Task<List<FinanceCategoryDto>> ListCategoriesAsync(CancellationToken ct)
    {
        await EnsureCategoriesAsync(ct);
        var list = await _db.FinanceCategories.AsNoTracking().OrderBy(c => c.Kind).ThenBy(c => c.IsArchived).ThenBy(c => c.Name).ToListAsync(ct);
        return list.Select(ToDto).ToList();
    }

    public async Task<FinanceCategoryDto> SaveCategoryAsync(int? id, FinanceCategoryInput input, CancellationToken ct)
    {
        var name = Required(input.Name, "name", 60);
        var kind = OneOf(input.Kind, CategoryKinds, "kind");
        FinanceCategory c;
        if (id is { } existing)
            c = await _db.FinanceCategories.FirstOrDefaultAsync(x => x.Id == existing, ct) ?? throw new KeyNotFoundException();
        else
        {
            c = new FinanceCategory();
            _db.FinanceCategories.Add(c);
        }
        if (await _db.FinanceCategories.AnyAsync(x => x.Id != c.Id && x.Kind == kind && x.Name == name, ct))
            throw new ArgumentException("Ya tienes una categoría con ese nombre.");
        c.Name = name;
        c.Kind = kind;
        c.Color = Color(input.Color, c.Color);
        c.Emoji = Optional(input.Emoji, 16);
        if (input.IsArchived is { } arch) c.IsArchived = arch;
        await _db.SaveChangesAsync(ct);
        return ToDto(c);
    }

    /// <summary>Borra la categoría: sus movimientos quedan sin categoría y su presupuesto desaparece.</summary>
    public async Task<bool> DeleteCategoryAsync(int id, CancellationToken ct)
    {
        var c = await _db.FinanceCategories.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (c is null) return false;
        _db.FinanceCategories.Remove(c);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    // ---------------- movimientos ----------------

    private static FinanceTransactionDto ToDto(FinanceTransaction t) => new(
        t.Id, t.AccountId, t.Account?.Name ?? "", D(t.Date), t.AmountCents, t.Kind,
        t.CategoryId, t.Category?.Name, t.Category?.Color, t.Category?.Emoji,
        t.TransferAccountId, t.TransferAccount?.Name, t.Note, t.RecurringId,
        t.HoldingId, t.Holding?.Name, t.HoldingUnits != null);

    public async Task<List<FinanceTransactionDto>> ListTransactionsAsync(
        string? from, string? to, int? accountId, int? categoryId, string? kind, string? q, int limit, CancellationToken ct)
    {
        var query = _db.FinanceTransactions.AsNoTracking()
            .Include(t => t.Account).Include(t => t.TransferAccount).Include(t => t.Category).Include(t => t.Holding).AsQueryable();
        if (from is { Length: > 0 }) { var f = ParseDate(from, "from"); query = query.Where(t => t.Date >= f); }
        if (to is { Length: > 0 }) { var tt = ParseDate(to, "to"); query = query.Where(t => t.Date <= tt); }
        if (accountId is { } acc) query = query.Where(t => t.AccountId == acc || t.TransferAccountId == acc);
        if (categoryId is { } cat) query = categoryId == 0 ? query.Where(t => t.CategoryId == null && t.Kind != "transfer") : query.Where(t => t.CategoryId == cat);
        if (kind is { Length: > 0 }) { var k = OneOf(kind, TransactionKinds, "kind"); query = query.Where(t => t.Kind == k); }
        var take = Math.Clamp(limit, 1, 2000);
        // Con búsqueda de texto se filtra en memoria, así que primero se traen más filas.
        var list = await query.OrderByDescending(t => t.Date).ThenByDescending(t => t.Id).Take(q is { Length: > 0 } ? 5000 : take).ToListAsync(ct);
        if (q is { Length: > 0 })
        {
            // Búsqueda en memoria: sin distinguir mayúsculas ni acentos, igual en SQLite y en Postgres.
            var needle = Fold(q);
            list = list.Where(t => Fold(t.Note ?? "").Contains(needle) || Fold(t.Category?.Name ?? "").Contains(needle)
                                   || Fold(t.Account?.Name ?? "").Contains(needle) || Fold(t.Holding?.Name ?? "").Contains(needle)).Take(take).ToList();
        }
        return list.Select(ToDto).ToList();
    }

    private const string Accented = "áàäâãéèëêíìïîóòöôõúùüûñç";
    private const string Plain = "aaaaaeeeeiiiiooooouuuunc";

    /// <summary>Minúsculas y sin tildes (a mano: con globalización invariante Normalize no descompone).</summary>
    private static string Fold(string s)
    {
        var sb = new StringBuilder(s.Length);
        foreach (var ch in s.ToLowerInvariant())
        {
            var i = Accented.IndexOf(ch);
            sb.Append(i >= 0 ? Plain[i] : ch);
        }
        return sb.ToString();
    }

    private async Task<FinanceTransaction> ValidateAsync(FinanceTransaction t, FinanceTransactionInput input, CancellationToken ct)
    {
        var kind = OneOf(input.Kind, TransactionKinds, "kind");
        Cents(input.AmountCents, "amountCents");
        var date = ParseDate(input.Date, "date");
        if (!await _db.FinanceAccounts.AnyAsync(a => a.Id == input.AccountId, ct)) throw new ArgumentException("La cuenta no existe.");
        int? transferTo = null;
        int? category = null;
        if (kind == "transfer")
        {
            if (input.TransferAccountId is not { } dest || !await _db.FinanceAccounts.AnyAsync(a => a.Id == dest, ct))
                throw new ArgumentException("Elige la cuenta de destino de la transferencia.");
            if (dest == input.AccountId) throw new ArgumentException("La cuenta de origen y la de destino no pueden ser la misma.");
            transferTo = dest;
        }
        else if (input.CategoryId is { } cat)
        {
            var c = await _db.FinanceCategories.AsNoTracking().FirstOrDefaultAsync(x => x.Id == cat, ct) ?? throw new ArgumentException("La categoría no existe.");
            if (c.Kind != kind) throw new ArgumentException(kind == "expense" ? "Esa categoría es de ingresos." : "Esa categoría es de gastos.");
            category = cat;
        }
        t.AccountId = input.AccountId;
        t.Date = date;
        t.AmountCents = input.AmountCents;
        t.Kind = kind;
        t.CategoryId = category;
        t.TransferAccountId = transferTo;
        t.Note = Optional(input.Note, 300);
        return t;
    }

    private async Task<FinanceTransactionDto> LoadDtoAsync(int id, CancellationToken ct)
    {
        var t = await _db.FinanceTransactions.AsNoTracking().Include(x => x.Account).Include(x => x.TransferAccount).Include(x => x.Category)
            .Include(x => x.Holding).FirstAsync(x => x.Id == id, ct);
        return ToDto(t);
    }

    /// <summary>Aportación puntual a una inversión: sale de la cuenta y compra participaciones al precio actual.</summary>
    private async Task<FinanceTransactionDto> CreateContributionAsync(FinanceTransactionInput input, CancellationToken ct)
    {
        Cents(input.AmountCents, "amountCents");
        var date = ParseDate(input.Date, "date");
        if (!await _db.FinanceAccounts.AnyAsync(a => a.Id == input.AccountId, ct)) throw new ArgumentException("La cuenta no existe.");
        if (input.HoldingId is not { } hid) throw new ArgumentException("Elige la inversión a la que aportar.");
        var h = await _db.FinanceHoldings.FirstOrDefaultAsync(x => x.Id == hid, ct) ?? throw new ArgumentException("La inversión no existe.");
        var t = Contribute(h, input.AccountId, date, input.AmountCents);
        t.Note = Optional(input.Note, 300) ?? $"Aportación a {h.Name}";
        _db.FinanceTransactions.Add(t);
        await _db.SaveChangesAsync(ct);
        return await LoadDtoAsync(t.Id, ct);
    }

    /// <summary>Suma participaciones y lo invertido a la posición y devuelve el movimiento (transferencia sin cuenta de destino).</summary>
    private static FinanceTransaction Contribute(FinanceHolding h, int accountId, DateTime date, long cents)
    {
        if (h.UnitPrice <= 0) throw new ArgumentException($"Pon primero el precio actual de «{h.Name}» para saber cuántas participaciones compras.");
        var units = Math.Round(cents / 100m / h.UnitPrice, 10);
        h.Quantity += units;
        h.CostBasisCents += cents;
        return new FinanceTransaction
        {
            AccountId = accountId, Date = date, AmountCents = cents, Kind = "transfer", HoldingId = h.Id, HoldingUnits = units,
        };
    }

    public async Task<FinanceTransactionDto> CreateTransactionAsync(FinanceTransactionInput input, CancellationToken ct)
    {
        if (input.Kind == "investment") return await CreateContributionAsync(input, ct);
        var t = await ValidateAsync(new FinanceTransaction(), input, ct);
        var shares = ValidShares(input.Shares, t.Kind, t.AmountCents);
        t.Shares = shares.Select(x => new FinanceTransactionShare { Name = x.Name, AmountCents = x.AmountCents }).ToList();
        _db.FinanceTransactions.Add(t);
        await _db.SaveChangesAsync(ct);
        return await LoadDtoAsync(t.Id, ct);
    }

    public async Task<FinanceTransactionDto?> UpdateTransactionAsync(int id, FinanceTransactionInput input, CancellationToken ct)
    {
        var t = await _db.FinanceTransactions.Include(x => x.Shares).ThenInclude(x => x.PaidTransaction)
            .FirstOrDefaultAsync(x => x.Id == id, ct);
        if (t is null) return null;
        var recurring = t.RecurringId;
        var oldDate = t.Date;
        if (t.HoldingUnits is not null)
        {
            // Aportación a una inversión: el importe y la cuenta ya movieron participaciones; solo se cambian fecha y concepto.
            t.Date = ParseDate(input.Date, "date");
            t.Note = Optional(input.Note, 300);
            if (recurring is not null && t.Date != oldDate) t.RecurringId = null;
            await _db.SaveChangesAsync(ct);
            return await LoadDtoAsync(t.Id, ct);
        }
        await ValidateAsync(t, input, ct);
        if (input.Shares is not null) SyncShares(t, ValidShares(input.Shares, t.Kind, t.AmountCents));
        else if (t.Kind != "expense" && t.Shares.Count > 0) SyncShares(t, []);
        // Si se cambia la fecha de uno generado por un recurrente, deja de estar ligado (evita chocar con el índice único).
        if (recurring is not null && t.Date != oldDate) t.RecurringId = null;
        await _db.SaveChangesAsync(ct);
        return await LoadDtoAsync(t.Id, ct);
    }

    /// <summary>
    /// Ajusta las personas de un gasto ya registrado, emparejando por nombre para no perder lo ya cobrado.
    /// Si cambia la parte de alguien que ya pagó, su ingreso se ajusta; si se quita a alguien que ya pagó, su ingreso se borra.
    /// </summary>
    private void SyncShares(FinanceTransaction t, List<FinanceShareInput> wanted)
    {
        var byName = wanted.ToDictionary(x => x.Name.ToLowerInvariant());
        foreach (var old in t.Shares.ToList())
        {
            if (byName.Remove(old.Name.ToLowerInvariant(), out var keep))
            {
                old.Name = keep.Name;
                old.AmountCents = keep.AmountCents;
                if (old.PaidTransaction is { } paid) paid.AmountCents = keep.AmountCents;
                continue;
            }
            if (old.PaidTransaction is { } income) _db.FinanceTransactions.Remove(income);
            _db.FinanceTransactionShares.Remove(old);
            t.Shares.Remove(old);
        }
        foreach (var x in wanted.Where(w => byName.ContainsKey(w.Name.ToLowerInvariant())))
            t.Shares.Add(new FinanceTransactionShare { Name = x.Name, AmountCents = x.AmountCents });
    }

    // ---------------- atajo del móvil ----------------

    /// <summary>
    /// "12,50", "12.5", "1.234,56 €", "-12,30" → céntimos (siempre positivos). Null si no es un importe.
    /// Igual que el parseAmount del cliente: con un solo separador y 1-2 decimales detrás, ese separador es el decimal.
    /// </summary>
    internal static long? ParseAmountText(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var t = new string(text.Where(c => char.IsDigit(c) || c is ',' or '.').ToArray());
        if (t.Length == 0 || !t.Any(char.IsDigit)) return null;
        int lastComma = t.LastIndexOf(','), lastDot = t.LastIndexOf('.');
        char? dec = null;
        if (lastComma >= 0 && lastDot >= 0) dec = lastComma > lastDot ? ',' : '.';
        else if (lastComma >= 0) dec = t.Length - lastComma - 1 <= 2 ? ',' : null;
        else if (lastDot >= 0) dec = t.Length - lastDot - 1 <= 2 && t.Count(c => c == '.') == 1 ? '.' : null;
        string whole = t, frac = "";
        if (dec is { } d)
        {
            var i = t.LastIndexOf(d);
            whole = t[..i];
            frac = t[(i + 1)..];
        }
        whole = new string(whole.Where(char.IsDigit).ToArray());
        if (whole.Length > 12) return null;
        var cents = (whole.Length == 0 ? 0 : long.Parse(whole, CultureInfo.InvariantCulture)) * 100
                    + (frac.Length == 0 ? 0 : long.Parse((frac + "0")[..2], CultureInfo.InvariantCulture));
        return cents;
    }

    /// <summary>Palabras del nombre del comercio → categoría (de las de partida). Solo se usa si el usuario tiene esa categoría.</summary>
    private static readonly (string Category, string[] Words)[] MerchantHints =
    [
        ("Supermercado", ["mercadona", "carrefour", "lidl", "aldi", "dia ", "eroski", "alcampo", "hipercor", "consum", "ahorramas",
            "bonpreu", "caprabo", "gadis", "froiz", "masymas", "spar", "condis", "covirán", "coviran", "supermerc", "supermarket", "super ",
            "alimentacion", "fruteria", "carniceria", "panaderia", "mercado", "hiber", "sanchez romero", "la plaza", "bm supermercados",
            "supercor", "family cash", "makro", "costco", "ahorra mas", "dialprix", "lupa", "hiperusera", "carrefour express"]),
        ("Restaurantes", ["restaur", "bar ", "cafe", "cafeteria", "mcdonald", "burger", "kfc", "telepizza", "domino", "pizza", "tapas",
            "taberna", "cerveceria", "starbucks", "just eat", "glovo", "uber eats", "deliveroo", "100 montaditos", "vips", "goiko", "sushi",
            "kebab", "bodega", "meson", "asador", "brasa", "lateral", "foster", "ginos", "tagliatella", "rodilla", "granier", "tgb",
            "the good burger", "five guys", "popeyes", "taco bell", "honest greens", "la sureña", "tony roma", "udon", "wok", "poke",
            "ramen", "tasca", "gastrobar", "cantina", "grill", "steakhouse", "pasteleria", "heladeria", "churreria", "tim hortons",
            "costa coffee", "pans & company", "panaria", "santagloria", "la mafia", "lizarran", "muerde la pasta", "foodoo"]),
        ("Transporte", ["repsol", "cepsa", "galp", "bp ", "shell", "petronor", "ballenoil", "plenoil", "gasolin", "carburante", "renfe",
            "metro", "emt", "tmb", "alsa", "avanza", "uber", "cabify", "bolt", "free now", "taxi", "parking", "aparcamiento", "autopista",
            "peaje", "iryo", "ouigo", "vueling", "iberia", "ryanair", "blablacar"]),
        ("Suscripciones", ["netflix", "spotify", "hbo", "max.com", "disney", "prime video", "amazon prime", "apple.com/bill", "icloud",
            "youtube", "google one", "dazn", "movistar plus", "filmin", "chatgpt", "openai", "anthropic", "claude"]),
        ("Ropa", ["zara", "bershka", "pull&bear", "pull and bear", "stradivarius", "massimo dutti", "h&m", "primark", "mango", "decathlon",
            "kiabi", "lefties", "springfield", "cortefiel", "nike", "adidas", "zalando", "shein", "vinted"]),
        ("Salud", ["farmacia", "parafarmacia", "clinica", "dental", "dentista", "optica", "hospital", "fisio", "sanitas", "adeslas", "mapfre salud"]),
        ("Casa", ["ikea", "leroy merlin", "bricomart", "bauhaus", "brico", "maisons du monde", "jysk", "conforama", "ferreteria"]),
        ("Facturas", ["iberdrola", "endesa", "naturgy", "totalenergies", "holaluz", "repsol luz", "canal de isabel", "aguas de", "movistar",
            "vodafone", "orange", "digi", "pepephone", "simyo", "lowi", "o2 ", "yoigo", "masmovil", "jazztel"]),
        ("Ocio", ["cine", "yelmo", "cinesa", "kinepolis", "teatro", "ticketmaster", "entradas", "steam", "playstation", "nintendo", "xbox",
            "fnac", "casa del libro", "museo", "gimnasio", "basic-fit", "basic fit", "mcfit", "anytime fitness", "booking", "airbnb", "hotel"]),
    ];

    private static FinanceCategory? GuessCategory(string foldedMerchant, List<FinanceCategory> cats)
    {
        // Por palabras, no por subcadenas, para que «dia» no salte con «India» ni «bar» con «Barcelona».
        var tokens = Regex.Split(foldedMerchant, "[^a-z0-9&]+").Where(t => t.Length > 0).ToList();
        var spaced = " " + string.Join(' ', tokens) + " ";
        bool Matches(string word)
        {
            var w = Fold(word).Trim();
            if (w.Contains(' ') || w.Contains('.') || w.Contains('/')) return spaced.Contains(" " + Regex.Replace(w, "[^a-z0-9&]+", " ").Trim() + " ");
            return w.Length >= 5 ? tokens.Any(t => t.StartsWith(w, StringComparison.Ordinal)) : tokens.Contains(w);
        }
        foreach (var (name, words) in MerchantHints)
        {
            if (!words.Any(Matches)) continue;
            var cat = cats.FirstOrDefault(c => Fold(c.Name) == Fold(name) && !c.IsArchived);
            if (cat is not null) return cat;
        }
        return null;
    }

    /// <summary>"gasto", "Ingreso", "inversión", "transfer"… → expense, income, transfer o investment. Sin tipo: gasto.</summary>
    internal static string QuickKind(string? kind)
    {
        var k = Fold(kind ?? "").Trim();
        if (k.Length == 0 || k.StartsWith("gast") || k == "expense") return "expense";
        if (k.StartsWith("ingres") || k == "income") return "income";
        if (k.StartsWith("transf")) return "transfer";
        if (k.StartsWith("invers") || k.StartsWith("invest") || k.StartsWith("aportac")) return "investment";
        throw new ArgumentException($"Tipo «{kind}» desconocido: usa Gasto, Ingreso, Transferencia o Inversión.");
    }

    private const string Arrow = " → ";

    private Task<List<FinanceAccount>> ActiveAccountsAsync(CancellationToken ct) =>
        _db.FinanceAccounts.AsNoTracking().Where(a => !a.IsArchived).OrderBy(a => a.SortOrder).ThenBy(a => a.Id).ToListAsync(ct);

    /// <summary>
    /// Opciones del atajo según el tipo: categorías de gasto o de ingreso; en transferencias, las otras cuentas, y en
    /// aportaciones, las inversiones. Si no se indica la cuenta de origen, se devuelven pares «Origen → Destino».
    /// </summary>
    public async Task<List<string>> QuickOptionsAsync(string? kind, string? account, CancellationToken ct)
    {
        var k = QuickKind(kind);
        if (k is "expense" or "income")
        {
            await EnsureCategoriesAsync(ct);
            return await _db.FinanceCategories.AsNoTracking().Where(c => c.Kind == k && !c.IsArchived).OrderBy(c => c.Name).Select(c => c.Name).ToListAsync(ct);
        }
        var accounts = await ActiveAccountsAsync(ct);
        var origin = ByName(accounts, a => a.Name, account);
        if (!string.IsNullOrWhiteSpace(account) && origin is null) throw new ArgumentException($"No hay ninguna cuenta llamada «{account.Trim()}».");
        if (k == "transfer")
            return origin is not null
                ? accounts.Where(b => b.Id != origin.Id).Select(b => b.Name).ToList()
                : accounts.SelectMany(a => accounts.Where(b => b.Id != a.Id).Select(b => a.Name + Arrow + b.Name)).ToList();
        var holdings = await _db.FinanceHoldings.AsNoTracking().OrderBy(h => h.Name).ToListAsync(ct);
        return origin is not null
            ? holdings.Select(h => h.Name).ToList()
            : accounts.SelectMany(a => holdings.Select(h => a.Name + Arrow + h.Name)).ToList();
    }

    /// <summary>Cuentas activas para el atajo; la del último movimiento va primero, para elegirla de un toque.</summary>
    public async Task<List<string>> QuickAccountsAsync(CancellationToken ct)
    {
        var accounts = await ActiveAccountsAsync(ct);
        var lastId = await _db.FinanceTransactions.AsNoTracking().Where(t => t.HoldingUnits == null)
            .OrderByDescending(t => t.Date).ThenByDescending(t => t.Id).Select(t => (int?)t.AccountId).FirstOrDefaultAsync(ct);
        return accounts.OrderBy(a => a.Id == lastId ? 0 : 1).Select(a => a.Name).ToList();
    }

    private static T? ByName<T>(IEnumerable<T> items, Func<T, string> name, string? wanted) where T : class
    {
        if (string.IsNullOrWhiteSpace(wanted)) return null;
        var w = Fold(wanted).Trim();
        var list = items.ToList();
        return list.FirstOrDefault(x => Fold(name(x)) == w) ?? list.FirstOrDefault(x => Fold(name(x)).Contains(w) || w.Contains(Fold(name(x))));
    }

    /// <summary>
    /// Apunta un movimiento desde el atajo (gasto, ingreso, transferencia o aportación a inversión).
    /// <c>Target</c> es lo elegido en la lista de opciones: la categoría, el destino, o «Origen → Destino».
    /// En gastos e ingresos sin categoría se usa la del último movimiento con el mismo concepto/comercio (y, en gastos, el nombre del comercio).
    /// La cuenta, por nombre o la del último movimiento de ese tipo.
    /// </summary>
    public async Task<FinanceQuickExpenseResult> QuickExpenseAsync(FinanceQuickExpense q, CancellationToken ct)
    {
        var kind = QuickKind(q.Kind);
        var cents = ParseAmountText(q.Amount) ?? throw new ArgumentException("Falta el importe (por ejemplo 12,50).");
        if (cents <= 0) throw new ArgumentException("El importe tiene que ser mayor que 0.");
        var accounts = await ActiveAccountsAsync(ct);
        if (accounts.Count == 0) throw new ArgumentException("Crea primero una cuenta en Finanzas → Patrimonio.");
        var note = Optional(q.Note, 300) ?? Optional(q.Merchant, 300);
        var date = string.IsNullOrWhiteSpace(q.Date) ? DateTime.Today : ParseDate(q.Date, "date");
        var euros = (cents / 100m).ToString("0.00", CultureInfo.InvariantCulture).Replace('.', ',') + " €";

        // «Origen → Destino» de la lista, o los campos account / to por separado.
        string? from = q.Account, to = q.To;
        if (q.Target is { } target && target.Contains('→'))
        {
            // El par elegido en la lista manda sobre los campos sueltos.
            var parts = target.Split('→', 2);
            from = parts[0].Trim();
            to = parts[1].Trim();
        }
        else if (kind is "transfer" or "investment" && !string.IsNullOrWhiteSpace(q.Target)) to ??= q.Target;
        FinanceAccount? named = ByName(accounts, a => a.Name, from);
        if (!string.IsNullOrWhiteSpace(from) && named is null) throw new ArgumentException($"No hay ninguna cuenta llamada «{from.Trim()}».");

        async Task<FinanceAccount> DefaultAccountAsync(string txKind)
        {
            var lastId = await _db.FinanceTransactions.AsNoTracking().Where(t => t.Kind == txKind && t.HoldingUnits == null)
                .OrderByDescending(t => t.Date).ThenByDescending(t => t.Id).Select(t => (int?)t.AccountId).FirstOrDefaultAsync(ct);
            return accounts.FirstOrDefault(a => a.Id == lastId) ?? accounts[0];
        }

        if (kind == "transfer")
        {
            var source = named ?? await DefaultAccountAsync("expense");
            var dest = ByName(accounts, a => a.Name, to) ?? throw new ArgumentException(string.IsNullOrWhiteSpace(to)
                ? "Elige la cuenta de destino (Origen → Destino)." : $"No hay ninguna cuenta llamada «{to.Trim()}».");
            if (dest.Id == source.Id) throw new ArgumentException("El origen y el destino son la misma cuenta.");
            var t = await CreateTransactionAsync(new FinanceTransactionInput(source.Id, D(date), cents, "transfer", null, dest.Id, note), ct);
            return new FinanceQuickExpenseResult(t.Id, cents, null, source.Name, D(date), $"Transferencia: {euros} de {source.Name} a {dest.Name}");
        }

        if (kind == "investment")
        {
            var source = named ?? await DefaultAccountAsync("expense");
            var holdings = await _db.FinanceHoldings.AsNoTracking().ToListAsync(ct);
            var h = ByName(holdings, x => x.Name, to) ?? throw new ArgumentException(string.IsNullOrWhiteSpace(to)
                ? "Elige la inversión (Cuenta → Inversión)." : $"No hay ninguna inversión llamada «{to.Trim()}».");
            var t = await CreateTransactionAsync(new FinanceTransactionInput(source.Id, D(date), cents, "investment", null, null, note, null, h.Id), ct);
            return new FinanceQuickExpenseResult(t.Id, cents, null, source.Name, D(date), $"Aportación: {euros} de {source.Name} a {h.Name}");
        }

        // La tarjeta de Cartera («BBVA Aqua», «imagin»…) elige la cuenta si alguna palabra de su nombre coincide.
        var byCard = named is null ? AccountForCard(accounts, q.Card) : null;
        var account = named ?? byCard ?? await DefaultAccountAsync(kind);
        var cardHint = named is null && byCard is null && !string.IsNullOrWhiteSpace(q.Card)
            ? $" · tarjeta «{q.Card.Trim()}» sin cuenta: pon su nombre a la cuenta" : "";
        await EnsureCategoriesAsync(ct);
        var cats = await _db.FinanceCategories.AsNoTracking().Where(c => c.Kind == kind).ToListAsync(ct);
        var category = ByName(cats, c => c.Name, q.Category ?? (q.Target is { } tg && !tg.Contains('→') ? tg : null));
        if (category is null && note is not null)
        {
            // Aprende del historial: el mismo comercio (o concepto) suele ir a la misma categoría.
            var key = Fold(note).Trim();
            var recent = await _db.FinanceTransactions.AsNoTracking().Where(t => t.Kind == kind && t.CategoryId != null && t.Note != null)
                .OrderByDescending(t => t.Date).ThenByDescending(t => t.Id).Take(500).Select(t => new { t.Note, t.CategoryId }).ToListAsync(ct);
            // Exacto; si no, el mismo comercio en otro local («Lateral Fleming» → «Lateral Castellana»): misma primera palabra.
            var first = FirstWord(key);
            var hit = recent.FirstOrDefault(t => Fold(t.Note!).Trim() == key)
                      ?? (first is null ? null : recent.FirstOrDefault(t => FirstWord(Fold(t.Note!)) == first));
            category = hit is null ? null : cats.FirstOrDefault(c => c.Id == hit.CategoryId);
            // Primera vez en ese comercio: se intenta por su nombre (cadenas conocidas y palabras típicas).
            if (kind == "expense") category ??= GuessCategory(key, cats);
        }
        var dto = await CreateTransactionAsync(new FinanceTransactionInput(account.Id, D(date), cents, kind, category?.Id, null, note), ct);
        var label = kind == "income" ? "Ingreso" : "Apuntado";
        var message = $"{label}: {euros} en {category?.Name ?? "sin categoría"} · {account.Name}" + (note is null ? "" : $" ({note})") + cardHint;
        return new FinanceQuickExpenseResult(dto.Id, cents, category?.Name, account.Name, D(date), message);
    }

    /// <summary>Palabras que no identifican a un comercio por sí solas.</summary>
    private static readonly HashSet<string> GenericWords =
        ["el", "la", "los", "las", "de", "del", "bar", "cafe", "restaurante", "rest", "the", "tienda", "super", "supermercado", "sl", "sa",
         "slu", "farmacia", "parking", "gasolinera", "estacion", "es", "eess", "www", "com", "pago", "compra", "tpv", "pos"];

    private static string? FirstWord(string folded) =>
        Regex.Split(folded, "[^a-z0-9&]+").FirstOrDefault(t => t.Length >= 3 && !GenericWords.Contains(t) && !t.All(char.IsDigit));

    private static readonly HashSet<string> CardWords = ["tarjeta", "card", "visa", "mastercard", "debito", "credito", "debit", "credit", "cuenta", "pay"];

    /// <summary>Cuenta cuyo nombre aparece en el de la tarjeta (o al revés), por palabras. Null si no hay una sola clara.</summary>
    private static FinanceAccount? AccountForCard(List<FinanceAccount> accounts, string? card)
    {
        if (string.IsNullOrWhiteSpace(card)) return null;
        static HashSet<string> Words(string s) =>
            Regex.Split(Fold(s), "[^a-z0-9]+").Where(t => t.Length >= 3 && !CardWords.Contains(t)).ToHashSet();
        var cardWords = Words(card);
        var exact = accounts.Where(a => Fold(a.Name).Trim() == Fold(card).Trim()).ToList();
        if (exact.Count == 1) return exact[0];
        var hits = accounts.Where(a => Words(a.Name).Overlaps(cardWords)).ToList();
        return hits.Count == 1 ? hits[0] : null;
    }

    /// <summary>Pone la categoría al último gasto o ingreso apuntado en los últimos 30 minutos.</summary>
    public async Task<string> QuickSetLastCategoryAsync(string? categoryName, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(categoryName)) throw new ArgumentException("Falta la categoría.");
        var since = DateTime.UtcNow.AddMinutes(-30);
        var t = await _db.FinanceTransactions.Where(x => (x.Kind == "expense" || x.Kind == "income") && x.CreatedAt >= since)
            .OrderByDescending(x => x.Id).FirstOrDefaultAsync(ct)
            ?? throw new ArgumentException("No hay ningún movimiento apuntado en la última media hora.");
        var cats = await _db.FinanceCategories.Where(c => c.Kind == t.Kind && !c.IsArchived).ToListAsync(ct);
        var cat = ByName(cats, c => c.Name, categoryName) ?? throw new ArgumentException($"No hay ninguna categoría llamada «{categoryName.Trim()}».");
        t.CategoryId = cat.Id;
        await _db.SaveChangesAsync(ct);
        var euros = (t.AmountCents / 100m).ToString("0.00", CultureInfo.InvariantCulture).Replace('.', ',') + " €";
        return $"Listo: {euros}" + (t.Note is null ? "" : $" ({t.Note})") + $" en {cat.Name}";
    }

    public async Task<bool> DeleteTransactionAsync(int id, CancellationToken ct)
    {
        var t = await _db.FinanceTransactions.Include(x => x.Holding).FirstOrDefaultAsync(x => x.Id == id, ct);
        if (t is null) return false;
        // Borrar una aportación devuelve las participaciones que compró.
        if (t.Holding is { } h && t.HoldingUnits is { } units)
        {
            h.Quantity = Math.Max(0, h.Quantity - units);
            h.CostBasisCents = Math.Max(0, h.CostBasisCents - t.AmountCents);
        }
        _db.FinanceTransactions.Remove(t);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    internal static string ImportHash(int accountId, DateTime date, long signedCents, string? note) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes($"{accountId}|{D(date)}|{signedCents}|{Fold(note ?? "").Trim()}"))).ToLowerInvariant();

    /// <summary>Importa filas de un CSV. Las que ya se importaron (misma cuenta, fecha, importe y concepto) se saltan.</summary>
    public async Task<FinanceImportResult> ImportAsync(FinanceImportInput input, CancellationToken ct)
    {
        if (!await _db.FinanceAccounts.AnyAsync(a => a.Id == input.AccountId, ct)) throw new ArgumentException("La cuenta no existe.");
        if (input.Rows is null || input.Rows.Count == 0) throw new ArgumentException("No hay filas que importar.");
        if (input.Rows.Count > 5000) throw new ArgumentException("Como mucho 5000 filas por importación.");
        var categories = await _db.FinanceCategories.AsNoTracking().ToDictionaryAsync(c => c.Id, c => c.Kind, ct);
        var existing = (await _db.FinanceTransactions.AsNoTracking().Where(t => t.AccountId == input.AccountId && t.ImportHash != null)
            .Select(t => t.ImportHash!).ToListAsync(ct)).ToHashSet();
        int imported = 0, skipped = 0;
        foreach (var row in input.Rows)
        {
            if (row.AmountCents == 0 || Math.Abs(row.AmountCents) > MaxCents || !WorkoutService.TryParseDate(row.Date, out var date)) { skipped++; continue; }
            var note = Optional(row.Note, 300);
            var hash = ImportHash(input.AccountId, date.Date, row.AmountCents, note);
            if (!existing.Add(hash)) { skipped++; continue; }
            var kind = row.AmountCents < 0 ? "expense" : "income";
            int? category = row.CategoryId is { } c && categories.TryGetValue(c, out var ck) && ck == kind ? c : null;
            _db.FinanceTransactions.Add(new FinanceTransaction
            {
                AccountId = input.AccountId, Date = date.Date, AmountCents = Math.Abs(row.AmountCents), Kind = kind,
                CategoryId = category, Note = note, ImportHash = hash,
            });
            imported++;
        }
        await _db.SaveChangesAsync(ct);
        return new FinanceImportResult(imported, skipped);
    }

    // ---------------- presupuestos ----------------

    private static DateTime ParseMonth(string? month)
    {
        if (month is { Length: > 0 })
        {
            if (DateTime.TryParseExact(month, "yyyy-MM", CultureInfo.InvariantCulture, DateTimeStyles.None, out var m)) return m;
            throw new ArgumentException("'month' debe tener el formato yyyy-MM.");
        }
        return MonthStart(DateTime.Today);
    }

    public async Task<List<FinanceBudgetDto>> ListBudgetsAsync(string? month, CancellationToken ct)
    {
        var start = ParseMonth(month);
        var end = start.AddMonths(1);
        var budgets = await _db.FinanceBudgets.AsNoTracking().Include(b => b.Category).ToListAsync(ct);
        var spent = await _db.FinanceTransactions.AsNoTracking()
            .Where(t => t.Kind == "expense" && t.Date >= start && t.Date < end && t.CategoryId != null)
            .GroupBy(t => t.CategoryId!.Value).Select(g => new { g.Key, Sum = g.Sum(x => x.AmountCents) })
            .ToDictionaryAsync(x => x.Key, x => x.Sum, ct);
        return budgets
            .Select(b => new FinanceBudgetDto(b.Id, b.CategoryId, b.Category?.Name ?? "", b.Category?.Color ?? "#94a3b8", b.Category?.Emoji,
                b.MonthlyLimitCents, spent.GetValueOrDefault(b.CategoryId)))
            .OrderByDescending(b => b.MonthlyLimitCents > 0 ? b.SpentCents / (double)b.MonthlyLimitCents : 0).ToList();
    }

    /// <summary>Crea o cambia el presupuesto de una categoría de gasto.</summary>
    public async Task<FinanceBudgetDto> UpsertBudgetAsync(FinanceBudgetInput input, CancellationToken ct)
    {
        Cents(input.MonthlyLimitCents, "monthlyLimitCents");
        var c = await _db.FinanceCategories.AsNoTracking().FirstOrDefaultAsync(x => x.Id == input.CategoryId, ct) ?? throw new ArgumentException("La categoría no existe.");
        if (c.Kind != "expense") throw new ArgumentException("Los presupuestos son para categorías de gasto.");
        var b = await _db.FinanceBudgets.FirstOrDefaultAsync(x => x.CategoryId == input.CategoryId, ct);
        if (b is null) { b = new FinanceBudget { CategoryId = input.CategoryId }; _db.FinanceBudgets.Add(b); }
        b.MonthlyLimitCents = input.MonthlyLimitCents;
        await _db.SaveChangesAsync(ct);
        return (await ListBudgetsAsync(null, ct)).First(x => x.Id == b.Id);
    }

    public async Task<bool> DeleteBudgetAsync(int id, CancellationToken ct)
    {
        var b = await _db.FinanceBudgets.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (b is null) return false;
        _db.FinanceBudgets.Remove(b);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    // ---------------- recurrentes ----------------

    private static FinanceRecurringDto ToDto(FinanceRecurring r)
    {
        var shares = r.Shares.OrderBy(s => s.Id).Select(s => new FinanceShareInput(s.Name, s.AmountCents)).ToList();
        return new(
            r.Id, r.Name, r.AmountCents, r.Kind, r.AccountId, r.Account?.Name ?? "", r.CategoryId, r.Category?.Name, r.Category?.Color, r.Category?.Emoji,
            r.Frequency, r.AnchorDay, D(r.NextDate), r.IsActive, MonthlyEquivalent(r.AmountCents, r.Frequency),
            shares, r.AmountCents - shares.Sum(s => s.AmountCents), r.HoldingId, r.Holding?.Name);
    }

    /// <summary>Valida las personas de un gasto compartido: nombre, importe positivo y que entre todas no pasen del total.</summary>
    private static List<FinanceShareInput> ValidShares(List<FinanceShareInput>? shares, string kind, long total)
    {
        var list = (shares ?? []).Select(x => new FinanceShareInput((x.Name ?? "").Trim(), x.AmountCents)).ToList();
        if (list.Count == 0) return list;
        if (kind != "expense") throw new ArgumentException("Solo los gastos se pueden compartir.");
        if (list.Count > 20) throw new ArgumentException("Como mucho 20 personas por gasto compartido.");
        foreach (var x in list)
        {
            if (x.Name.Length == 0) throw new ArgumentException("Cada persona necesita un nombre.");
            if (x.Name.Length > 60) throw new ArgumentException("Los nombres admiten como mucho 60 caracteres.");
            if (x.AmountCents <= 0) throw new ArgumentException($"Indica cuánto le toca a {x.Name}.");
        }
        if (list.Select(x => x.Name.ToLowerInvariant()).Distinct().Count() != list.Count)
            throw new ArgumentException("Hay nombres repetidos.");
        if (list.Sum(x => x.AmountCents) > total)
            throw new ArgumentException("Entre todos pagan más que el gasto completo.");
        return list;
    }

    public async Task<List<FinanceRecurringDto>> ListRecurringsAsync(CancellationToken ct)
    {
        var list = await _db.FinanceRecurrings.AsNoTracking().Include(r => r.Account).Include(r => r.Category).Include(r => r.Shares).Include(r => r.Holding)
            .OrderByDescending(r => r.IsActive).ThenBy(r => r.NextDate).ToListAsync(ct);
        return list.Select(ToDto).ToList();
    }

    public async Task<FinanceRecurringDto> SaveRecurringAsync(int? id, FinanceRecurringInput input, CancellationToken ct)
    {
        var name = Required(input.Name, "name", 100);
        var kind = OneOf(input.Kind, RecurringKinds, "kind");
        var freq = OneOf(input.Frequency, Frequencies, "frequency");
        Cents(input.AmountCents, "amountCents");
        var next = ParseDate(input.NextDate, "nextDate");
        if (!await _db.FinanceAccounts.AnyAsync(a => a.Id == input.AccountId, ct)) throw new ArgumentException("La cuenta no existe.");
        int? category = null;
        int? holding = null;
        if (kind == "investment")
        {
            if (input.HoldingId is not { } hid) throw new ArgumentException("Elige la inversión a la que aportar.");
            var h = await _db.FinanceHoldings.AsNoTracking().FirstOrDefaultAsync(x => x.Id == hid, ct) ?? throw new ArgumentException("La inversión no existe.");
            if (h.UnitPrice <= 0) throw new ArgumentException($"Pon primero el precio actual de «{h.Name}» para saber cuántas participaciones compra cada aportación.");
            holding = hid;
        }
        else if (input.CategoryId is { } cat)
        {
            var c = await _db.FinanceCategories.AsNoTracking().FirstOrDefaultAsync(x => x.Id == cat, ct) ?? throw new ArgumentException("La categoría no existe.");
            if (c.Kind != kind) throw new ArgumentException("La categoría no es del mismo tipo (gasto o ingreso).");
            category = cat;
        }
        var shares = ValidShares(input.Shares, kind, input.AmountCents);
        FinanceRecurring r;
        if (id is { } existing)
            r = await _db.FinanceRecurrings.Include(x => x.Shares).FirstOrDefaultAsync(x => x.Id == existing, ct) ?? throw new KeyNotFoundException();
        else
        {
            r = new FinanceRecurring();
            _db.FinanceRecurrings.Add(r);
        }
        r.Name = name;
        r.Kind = kind;
        r.Frequency = freq;
        r.AmountCents = input.AmountCents;
        r.AccountId = input.AccountId;
        r.CategoryId = category;
        r.HoldingId = holding;
        r.NextDate = next;
        r.AnchorDay = next.Day;
        if (input.IsActive is { } active) r.IsActive = active;
        // Las personas solo afectan a los cargos futuros: los ya registrados conservan su reparto.
        if (input.Shares is not null)
        {
            _db.FinanceRecurringShares.RemoveRange(r.Shares);
            r.Shares = shares.Select(x => new FinanceRecurringShare { Name = x.Name, AmountCents = x.AmountCents }).ToList();
        }
        await _db.SaveChangesAsync(ct);
        await MaterializeRecurringAsync(DateTime.Today, ct);
        var saved = await _db.FinanceRecurrings.AsNoTracking().Include(x => x.Account).Include(x => x.Category).Include(x => x.Shares).Include(x => x.Holding)
            .FirstAsync(x => x.Id == r.Id, ct);
        return ToDto(saved);
    }

    /// <summary>Borra el recurrente. Los movimientos que ya registró se conservan.</summary>
    public async Task<bool> DeleteRecurringAsync(int id, CancellationToken ct)
    {
        var r = await _db.FinanceRecurrings.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (r is null) return false;
        _db.FinanceRecurrings.Remove(r);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>
    /// Registra los recurrentes activos cuya fecha ya llegó (también los atrasados) y avanza su próxima fecha.
    /// Es idempotente: el índice único (RecurringId, Date) impide duplicados si dos peticiones coinciden.
    /// </summary>
    public async Task<int> MaterializeRecurringAsync(DateTime today, CancellationToken ct)
    {
        var due = await _db.FinanceRecurrings.Include(r => r.Shares).Include(r => r.Holding).Where(r => r.IsActive && r.NextDate <= today).ToListAsync(ct);
        if (due.Count == 0) return 0;
        var posted = 0;
        foreach (var r in due)
        {
            var dates = new List<DateTime>();
            var next = r.NextDate;
            for (var guard = 0; next <= today && guard < 400; guard++)
            {
                dates.Add(next);
                next = NextOccurrence(next, r.Frequency, r.AnchorDay);
            }
            var already = (await _db.FinanceTransactions.Where(t => t.RecurringId == r.Id && dates.Contains(t.Date)).Select(t => t.Date).ToListAsync(ct)).ToHashSet();
            foreach (var d in dates.Where(d => !already.Contains(d)))
            {
                if (r.Kind == "investment")
                {
                    // Aportación: sale de la cuenta como transferencia y compra participaciones al precio actual.
                    if (r.Holding is not { UnitPrice: > 0 } h) continue;
                    var c = Contribute(h, r.AccountId, d, r.AmountCents);
                    c.Note = r.Name;
                    c.RecurringId = r.Id;
                    _db.FinanceTransactions.Add(c);
                    posted++;
                    continue;
                }
                _db.FinanceTransactions.Add(new FinanceTransaction
                {
                    AccountId = r.AccountId, Date = d, AmountCents = r.AmountCents, Kind = r.Kind, CategoryId = r.CategoryId,
                    Note = r.Name, RecurringId = r.Id,
                    // Gasto compartido: se registra entero y queda apuntado lo que debe cada persona.
                    Shares = r.Shares.Select(x => new FinanceTransactionShare { Name = x.Name, AmountCents = x.AmountCents }).ToList(),
                });
                posted++;
            }
            r.NextDate = next;
        }
        try
        {
            await _db.SaveChangesAsync(ct);
        }
        catch (DbUpdateException)
        {
            // Otra petición los registró a la vez: lo suyo ya está guardado.
            _db.ChangeTracker.Clear();
            return 0;
        }
        return posted;
    }

    // ---------------- gastos compartidos ----------------

    private static FinanceShareItemDto ToDto(FinanceTransactionShare x) => new(
        x.Id, x.TransactionId, x.Name, x.AmountCents,
        D(x.Transaction!.Date), x.Transaction.Note ?? x.Transaction.Category?.Name ?? "Gasto compartido", x.Transaction.RecurringId,
        x.Transaction.AccountId, x.Transaction.Account?.Name ?? "",
        x.PaidTransactionId != null, x.PaidTransactionId, x.PaidTransaction is { } p ? D(p.Date) : null);

    private IQueryable<FinanceTransactionShare> SharesQuery() => _db.FinanceTransactionShares
        .Include(x => x.Transaction!).ThenInclude(t => t.Account)
        .Include(x => x.Transaction!).ThenInclude(t => t.Category)
        .Include(x => x.PaidTransaction);

    /// <summary>Lo que te deben de gastos compartidos: pendientes primero; con <paramref name="all"/> también lo cobrado (últimos 200).</summary>
    public async Task<List<FinanceShareItemDto>> ListSharesAsync(bool all, int? transactionId, CancellationToken ct)
    {
        var q = SharesQuery().AsNoTracking();
        if (transactionId is { } tx) q = q.Where(x => x.TransactionId == tx);
        else if (!all) q = q.Where(x => x.PaidTransactionId == null);
        var list = await q.OrderBy(x => x.PaidTransactionId != null).ThenByDescending(x => x.Transaction!.Date).ThenBy(x => x.Id)
            .Take(200).ToListAsync(ct);
        return list.Select(ToDto).ToList();
    }

    /// <summary>Marca como cobrada la parte de una persona: crea un ingreso con su importe en la cuenta del gasto.</summary>
    public async Task<FinanceShareItemDto?> MarkSharePaidAsync(int id, CancellationToken ct)
    {
        var x = await SharesQuery().FirstOrDefaultAsync(s => s.Id == id, ct);
        if (x is null) return null;
        if (x.PaidTransactionId is null)
        {
            var income = new FinanceTransaction
            {
                AccountId = x.Transaction!.AccountId,
                Date = DateTime.Today,
                AmountCents = x.AmountCents,
                Kind = "income",
                Note = Optional($"{x.Name} · {x.Transaction.Note ?? "gasto compartido"}", 300),
            };
            x.PaidTransaction = income;
            _db.FinanceTransactions.Add(income);
            await _db.SaveChangesAsync(ct);
        }
        return ToDto(x);
    }

    /// <summary>Deshace el cobro: borra el ingreso que se creó y la parte vuelve a quedar pendiente.</summary>
    public async Task<FinanceShareItemDto?> MarkShareUnpaidAsync(int id, CancellationToken ct)
    {
        var x = await SharesQuery().FirstOrDefaultAsync(s => s.Id == id, ct);
        if (x is null) return null;
        if (x.PaidTransaction is { } income)
        {
            x.PaidTransactionId = null;
            x.PaidTransaction = null;
            _db.FinanceTransactions.Remove(income);
            await _db.SaveChangesAsync(ct);
        }
        return ToDto(x);
    }

    // ---------------- deudas e inversiones ----------------

    private static FinanceDebtDto ToDto(FinanceDebt d) => new(
        d.Id, d.Name, d.OutstandingCents, d.InterestRatePct, d.MonthlyPaymentCents, d.Notes,
        MonthsLeft(d.OutstandingCents, d.InterestRatePct, d.MonthlyPaymentCents), D(d.UpdatedAt));

    public async Task<List<FinanceDebtDto>> ListDebtsAsync(CancellationToken ct) =>
        (await _db.FinanceDebts.AsNoTracking().OrderByDescending(d => d.OutstandingCents).ToListAsync(ct)).Select(ToDto).ToList();

    public async Task<FinanceDebtDto> SaveDebtAsync(int? id, FinanceDebtInput input, CancellationToken ct)
    {
        var name = Required(input.Name, "name", 100);
        Cents(input.OutstandingCents, "outstandingCents", allowZero: true);
        Cents(input.MonthlyPaymentCents, "monthlyPaymentCents", allowZero: true);
        if (double.IsNaN(input.InterestRatePct) || input.InterestRatePct < 0 || input.InterestRatePct > 100)
            throw new ArgumentException("'interestRatePct' debe estar entre 0 y 100.");
        FinanceDebt d;
        if (id is { } existing)
            d = await _db.FinanceDebts.FirstOrDefaultAsync(x => x.Id == existing, ct) ?? throw new KeyNotFoundException();
        else
        {
            d = new FinanceDebt();
            _db.FinanceDebts.Add(d);
        }
        d.Name = name;
        d.OutstandingCents = input.OutstandingCents;
        d.InterestRatePct = input.InterestRatePct;
        d.MonthlyPaymentCents = input.MonthlyPaymentCents;
        d.Notes = Optional(input.Notes, 1000);
        d.UpdatedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync(ct);
        return ToDto(d);
    }

    public async Task<bool> DeleteDebtAsync(int id, CancellationToken ct)
    {
        var d = await _db.FinanceDebts.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (d is null) return false;
        _db.FinanceDebts.Remove(d);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    private static long HoldingValue(FinanceHolding h) => (long)Math.Round(h.Quantity * h.UnitPrice * 100m);

    private static FinanceHoldingDto ToDto(FinanceHolding h)
    {
        var value = HoldingValue(h);
        return new(h.Id, h.Name, h.Kind, h.Symbol, h.Quantity, h.CostBasisCents, h.UnitPrice, value, value - h.CostBasisCents, D(h.PriceUpdatedAt));
    }

    public async Task<List<FinanceHoldingDto>> ListHoldingsAsync(CancellationToken ct) =>
        (await _db.FinanceHoldings.AsNoTracking().ToListAsync(ct)).Select(ToDto).OrderByDescending(h => h.ValueCents).ToList();

    public async Task<FinanceHoldingDto> SaveHoldingAsync(int? id, FinanceHoldingInput input, CancellationToken ct)
    {
        var name = Required(input.Name, "name", 100);
        var kind = OneOf(input.Kind, HoldingKinds, "kind");
        if (input.Quantity < 0 || input.Quantity > 1_000_000_000_000m) throw new ArgumentException("'quantity' no es válida.");
        if (input.UnitPrice < 0 || input.UnitPrice > 1_000_000_000m) throw new ArgumentException("'unitPrice' no es válido.");
        Cents(input.CostBasisCents, "costBasisCents", allowZero: true);
        FinanceHolding h;
        if (id is { } existing)
            h = await _db.FinanceHoldings.FirstOrDefaultAsync(x => x.Id == existing, ct) ?? throw new KeyNotFoundException();
        else
        {
            h = new FinanceHolding();
            _db.FinanceHoldings.Add(h);
        }
        if (h.UnitPrice != input.UnitPrice || id is null) h.PriceUpdatedAt = DateTime.UtcNow;
        h.Name = name;
        h.Kind = kind;
        h.Symbol = Optional(input.Symbol, 20)?.ToUpperInvariant();
        h.Quantity = input.Quantity;
        h.CostBasisCents = input.CostBasisCents;
        h.UnitPrice = input.UnitPrice;
        await _db.SaveChangesAsync(ct);
        return ToDto(h);
    }

    public async Task<bool> DeleteHoldingAsync(int id, CancellationToken ct)
    {
        var h = await _db.FinanceHoldings.FirstOrDefaultAsync(x => x.Id == id, ct);
        if (h is null) return false;
        _db.FinanceHoldings.Remove(h);
        await _db.SaveChangesAsync(ct);
        return true;
    }

    // ---------------- resumen y patrimonio ----------------

    /// <summary>Media mensual de ingresos y gastos de los últimos meses completos (hasta 3) con movimientos.</summary>
    private static (long Income, long Expense, int Months) MonthlyAverages(List<Flow> flows, DateTime today)
    {
        var thisMonth = MonthStart(today);
        var real = flows.Where(f => f.Kind != "transfer").ToList();
        if (real.Count == 0) return (0, 0, 0);
        var first = MonthStart(real.Min(f => f.Date));
        // Meses completos disponibles antes del actual, como mucho 3.
        var months = Math.Min(3, (thisMonth.Year - first.Year) * 12 + thisMonth.Month - first.Month);
        DateTime from;
        double divisor;
        if (months >= 1)
        {
            from = thisMonth.AddMonths(-months);
            divisor = months;
            real = real.Where(f => f.Date >= from && f.Date < thisMonth).ToList();
        }
        else
        {
            // Solo hay datos de este mes: se usa lo que va de mes (mejor que nada, y se avisa en el veredicto).
            from = thisMonth;
            divisor = 1;
            real = real.Where(f => f.Date >= thisMonth && f.Date <= today).ToList();
        }
        var income = real.Where(f => f.Kind == "income").Sum(f => f.AmountCents);
        var expense = real.Where(f => f.Kind == "expense").Sum(f => f.AmountCents);
        return ((long)Math.Round(income / divisor), (long)Math.Round(expense / divisor), Math.Max(months, 0));
    }

    private static bool IsPayroll(string? category, string? name) =>
        Fold(category ?? "").Trim() == "nomina" || Fold(name ?? "").Contains("nomina");

    /// <summary>
    /// Días de cobro de la nómina (de más antiguo a más reciente, todos ≤ hoy, como mucho 14), para medir el mes
    /// «de nómina a nómina». Sale del recurrente mensual de nómina si lo hay (categoría Nómina o «nómina» en el nombre)
    /// o, si no, de los ingresos de nómina ya apuntados. Vacío si no hay nómina: entonces se usa el mes natural.
    /// </summary>
    private async Task<List<DateTime>> PaydaysAsync(DateTime today, CancellationToken ct)
    {
        var recurrings = await _db.FinanceRecurrings.AsNoTracking().Include(r => r.Category)
            .Where(r => r.IsActive && r.Kind == "income" && r.Frequency == "monthly").ToListAsync(ct);
        var payroll = recurrings.Where(r => IsPayroll(r.Category?.Name, r.Name)).OrderByDescending(r => r.AmountCents).FirstOrDefault();
        var days = new List<DateTime>();
        if (payroll is not null)
        {
            static DateTime Prev(DateTime d, int anchor) { var m = d.AddMonths(-1); return OnDay(m.Year, m.Month, anchor); }
            var d = payroll.NextDate;
            for (var guard = 0; d > today && guard < 400; guard++) d = Prev(d, payroll.AnchorDay);
            for (var i = 0; i < 14; i++) { days.Add(d); d = Prev(d, payroll.AnchorDay); }
            days.Reverse();
            return days;
        }

        var since = today.AddMonths(-15);
        var incomes = await _db.FinanceTransactions.AsNoTracking().Include(t => t.Category)
            .Where(t => t.Kind == "income" && t.Date <= today && t.Date >= since).ToListAsync(ct);
        foreach (var date in incomes.Where(t => IsPayroll(t.Category?.Name, t.Note)).Select(t => t.Date).Distinct().OrderBy(d => d))
            // Dos cobros muy seguidos (una paga extra, un ajuste) no abren un periodo nuevo.
            if (days.Count == 0 || (date - days[^1]).TotalDays > 20) days.Add(date);
        // Si la última nómina apuntada es muy antigua, ya no sirve para marcar el periodo actual.
        if (days.Count > 0 && (today - days[^1]).TotalDays > 45) days.Clear();
        return days.TakeLast(14).ToList();
    }

    /// <summary>
    /// Ingresos y gastos medios por «mes de nómina» (los últimos 3 periodos completos entre nóminas). Sin nómina, por mes natural.
    /// Months es el número de periodos completos usados (0 = solo lo que va del actual).
    /// </summary>
    private static (long Income, long Expense, int Months) PeriodAverages(List<Flow> flows, DateTime today, List<DateTime> paydays)
    {
        if (paydays.Count == 0) return MonthlyAverages(flows, today);
        var real = flows.Where(f => f.Kind != "transfer").ToList();
        if (real.Count == 0) return (0, 0, 0);
        var first = real.Min(f => f.Date);
        var current = paydays[^1];
        var periods = 0;
        var from = current;
        for (var i = paydays.Count - 2; i >= 0 && periods < 3; i--)
        {
            if (paydays[i + 1] <= first) break; // ese periodo es anterior a tus primeros datos
            from = paydays[i];
            periods++;
        }
        List<Flow> window;
        double divisor;
        if (periods > 0)
        {
            window = real.Where(f => f.Date >= from && f.Date < current).ToList();
            divisor = periods;
        }
        else
        {
            window = real.Where(f => f.Date >= current && f.Date <= today).ToList();
            divisor = 1;
        }
        var income = window.Where(f => f.Kind == "income").Sum(f => f.AmountCents);
        var expense = window.Where(f => f.Kind == "expense").Sum(f => f.AmountCents);
        return ((long)Math.Round(income / divisor), (long)Math.Round(expense / divisor), periods);
    }

    public async Task<FinanceOverviewDto> OverviewAsync(CancellationToken ct)
    {
        var today = DateTime.Today;
        var posted = await MaterializeRecurringAsync(today, ct);
        await EnsureCategoriesAsync(ct);

        var accounts = await _db.FinanceAccounts.AsNoTracking().OrderBy(a => a.IsArchived).ThenBy(a => a.SortOrder).ThenBy(a => a.Name).ToListAsync(ct);
        var flows = await FlowsAsync(ct);
        var balances = Balances(accounts, flows);
        var holdings = await _db.FinanceHoldings.AsNoTracking().ToListAsync(ct);
        var debts = await _db.FinanceDebts.AsNoTracking().ToListAsync(ct);

        var accountsTotal = accounts.Sum(a => balances[a.Id]);
        var liquid = accounts.Where(a => !a.IsArchived && LiquidTypes.Contains(a.Type)).Sum(a => balances[a.Id]);
        var investments = holdings.Sum(HoldingValue);
        var debtTotal = debts.Sum(d => d.OutstandingCents);
        // Una cuenta en negativo (p. ej. una tarjeta) cuenta como pasivo, no como activo negativo.
        var negativeAccounts = accounts.Where(a => balances[a.Id] < 0).Sum(a => -balances[a.Id]);
        var assets = accountsTotal + negativeAccounts + investments;
        var liabilities = debtTotal + negativeAccounts;

        var monthStart = MonthStart(today);
        // El «mes» del resumen va de nómina a nómina si hay nómina; si no, es el mes natural.
        var paydays = await PaydaysAsync(today, ct);
        var periodStart = paydays.Count > 0 ? paydays[^1] : monthStart;
        var monthFlows = flows.Where(f => f.Date >= periodStart && f.Date <= today).ToList();
        var (avgIncome, avgExpense, monthsOfData) = PeriodAverages(flows, today, paydays);

        // Histórico: saldo de las cuentas al cierre de cada uno de los últimos 12 meses
        // (inversiones y deudas con su valor actual, porque no guardan historia).
        var history = new List<FinanceHistoryPointDto>();
        for (var i = 11; i >= 0; i--)
        {
            var m = monthStart.AddMonths(-i);
            var end = i == 0 ? today : m.AddMonths(1).AddDays(-1);
            var b = Balances(accounts, flows, end);
            history.Add(new FinanceHistoryPointDto(m.ToString("yyyy-MM", CultureInfo.InvariantCulture), b.Values.Sum() + investments - debtTotal));
        }

        var categories = await _db.FinanceCategories.AsNoTracking().ToDictionaryAsync(c => c.Id, ct);
        var monthExpenses = await _db.FinanceTransactions.AsNoTracking()
            .Where(t => t.Kind == "expense" && t.Date >= periodStart && t.Date <= today)
            .GroupBy(t => t.CategoryId).Select(g => new { g.Key, Sum = g.Sum(x => x.AmountCents) }).ToListAsync(ct);
        var byCategory = monthExpenses
            .Select(x => x.Key is { } id && categories.TryGetValue(id, out var c)
                ? new FinanceCategorySpendDto(id, c.Name, c.Color, c.Emoji, x.Sum)
                : new FinanceCategorySpendDto(null, "Sin categoría", "#64748b", null, x.Sum))
            .OrderByDescending(x => x.AmountCents).ToList();

        var recurrings = await _db.FinanceRecurrings.AsNoTracking().Include(r => r.Category).Where(r => r.IsActive).ToListAsync(ct);
        var upcoming = new List<FinanceUpcomingDto>();
        var horizon = today.AddDays(30);
        foreach (var r in recurrings)
        {
            var d = r.NextDate;
            for (var guard = 0; d <= horizon && guard < 10; guard++)
            {
                if (d > today) upcoming.Add(new FinanceUpcomingDto(r.Id, r.Name, D(d), r.AmountCents, r.Kind, r.Kind == "investment" ? "📈" : r.Category?.Emoji));
                d = NextOccurrence(d, r.Frequency, r.AnchorDay);
            }
        }

        var pendingShares = await _db.FinanceTransactionShares.AsNoTracking().Where(x => x.PaidTransactionId == null)
            .Select(x => x.AmountCents).ToListAsync(ct);

        var hasData = accounts.Count > 0 || holdings.Count > 0 || debts.Count > 0;
        // Patrimonio justo antes de empezar el periodo (el día antes de la última nómina, o el cierre del mes anterior).
        var atPeriodStart = Balances(accounts, flows, periodStart.AddDays(-1)).Values.Sum() + investments - debtTotal;
        return new FinanceOverviewDto(
            hasData,
            assets - liabilities, assets, liabilities,
            liquid, accountsTotal, investments, debtTotal,
            monthStart.ToString("yyyy-MM", CultureInfo.InvariantCulture),
            monthFlows.Where(f => f.Kind == "income").Sum(f => f.AmountCents),
            monthFlows.Where(f => f.Kind == "expense").Sum(f => f.AmountCents),
            avgIncome, avgExpense, monthsOfData,
            accounts.Select(a => ToDto(a, balances[a.Id])).ToList(),
            await ListBudgetsAsync(null, ct),
            upcoming.OrderBy(u => u.Date).Take(8).ToList(),
            history,
            byCategory,
            posted,
            pendingShares.Sum(),
            pendingShares.Count,
            D(periodStart), paydays.Count > 0, atPeriodStart);
    }

    // ---------------- ¿me lo puedo permitir? ----------------

    /// <summary>Formato español a mano (el servidor corre en modo de globalización invariante): 1.234,5 €.</summary>
    internal static string Eur(long cents)
    {
        var neg = cents < 0;
        var abs = Math.Abs(cents);
        var whole = (abs / 100).ToString("#,0", CultureInfo.InvariantCulture).Replace(',', '.');
        var dec = abs % 100;
        var text = dec == 0 ? whole : $"{whole},{dec:00}";
        return (neg ? "-" : "") + text + " €";
    }

    public async Task<FinanceAffordResultDto> AffordAsync(FinanceAffordInput input, CancellationToken ct)
    {
        Cents(input.PriceCents, "priceCents");
        var mode = OneOf(input.Mode, ["cash", "financed"], "mode");
        var bufferMonths = Math.Clamp(input.BufferMonths ?? 3, 0, 24);
        var today = DateTime.Today;
        await MaterializeRecurringAsync(today, ct);

        var accounts = await _db.FinanceAccounts.AsNoTracking().Where(a => !a.IsArchived).ToListAsync(ct);
        var flows = await FlowsAsync(ct);
        var balances = Balances(accounts, flows);
        var liquid = accounts.Where(a => LiquidTypes.Contains(a.Type)).Sum(a => balances[a.Id]);
        var (avgIncome, avgExpense, monthsOfData) = PeriodAverages(flows, today, await PaydaysAsync(today, ct));
        var debts = await _db.FinanceDebts.AsNoTracking().ToListAsync(ct);
        // Cuenta de la que saldría el dinero (opcional). Sin ella se mira todo el dinero disponible.
        FinanceAccount? payFrom = null;
        if (input.AccountId is { } accId)
            payFrom = accounts.FirstOrDefault(a => a.Id == accId) ?? throw new ArgumentException("La cuenta no existe.");
        long? accountAfter = payFrom is null ? null : balances[payFrom.Id] - (mode == "cash" ? input.PriceCents : 0);
        var debtPayments = debts.Sum(d => d.MonthlyPaymentCents);
        var free = avgIncome - avgExpense;
        var buffer = bufferMonths * avgExpense;
        var reasons = new List<string>();
        if (monthsOfData == 0)
            reasons.Add("Aún hay menos de un mes completo de movimientos: el cálculo de ingresos y gastos es provisional.");

        string verdict;
        string headline;
        long liquidAfter;
        long? payment = null, totalInterest = null;
        int? monthsToSave = null;
        double? debtRatio = null;

        if (mode == "cash" && payFrom is not null && accountAfter < 0)
        {
            // En esa cuenta no hay bastante: no se puede pagar desde ahí, aunque el total sí llegue.
            liquidAfter = liquid - input.PriceCents;
            verdict = "no";
            headline = $"No te llega en {payFrom.Name}";
            reasons.Add($"En {payFrom.Name} tienes {Eur(balances[payFrom.Id])}: te faltan {Eur(-accountAfter!.Value)}.");
            reasons.Add(liquidAfter >= 0
                ? $"Con el resto de tus cuentas sí llegarías: pasa {Eur(-accountAfter.Value)} a {payFrom.Name} antes de pagar."
                : $"Ni juntando todas tus cuentas llegas: te faltan {Eur(-liquidAfter)}.");
            var spareAll = Math.Max(0, liquid - buffer);
            if (free > 0 && input.PriceCents > spareAll)
                monthsToSave = (int)Math.Ceiling((input.PriceCents - spareAll) / (double)free);
        }
        else if (mode == "cash")
        {
            liquidAfter = liquid - input.PriceCents;
            var spare = Math.Max(0, liquid - buffer);
            if (free > 0 && input.PriceCents > spare)
                monthsToSave = (int)Math.Ceiling((input.PriceCents - spare) / (double)free);
            if (liquidAfter >= buffer && liquid > 0)
            {
                verdict = "yes";
                headline = "Sí, te lo puedes permitir";
                reasons.Add($"Después de pagarlo te quedarían {Eur(liquidAfter)} disponibles.");
                if (buffer > 0) reasons.Add($"Sigues teniendo tu colchón de {bufferMonths} meses de gastos ({Eur(buffer)}).");
            }
            else if (liquidAfter >= 0)
            {
                verdict = "tight";
                headline = "Puedes, pero vas justo";
                var monthsLeft = avgExpense > 0 ? liquidAfter / (double)avgExpense : 0;
                reasons.Add($"Te quedarían {Eur(liquidAfter)}: unos {monthsLeft.ToString("0.#", CultureInfo.InvariantCulture).Replace('.', ',')} meses de gastos, por debajo de los {bufferMonths} de colchón.");
                if (monthsToSave is { } m) reasons.Add($"Si ahorras lo de siempre, en {m} {(m == 1 ? "mes" : "meses")} podrías comprarlo sin tocar el colchón.");
            }
            else
            {
                verdict = "no";
                headline = "Ahora mismo no te llega";
                reasons.Add($"Te faltan {Eur(-liquidAfter)} de dinero disponible.");
                if (monthsToSave is { } m) reasons.Add($"Ahorrando {Eur(free)} al mes, lo tendrías en {m} {(m == 1 ? "mes" : "meses")} sin tocar el colchón.");
                else if (free <= 0) reasons.Add("Ahora mismo gastas lo mismo o más de lo que ingresas, así que no estás ahorrando.");
            }
        }
        else
        {
            var months = Math.Clamp(input.Months ?? 12, 1, 480);
            var rate = Math.Clamp(input.InterestRatePct ?? 0, 0, 100);
            payment = LoanPayment(input.PriceCents, rate, months);
            totalInterest = payment.Value * months - input.PriceCents;
            liquidAfter = liquid;
            debtRatio = avgIncome > 0 ? Math.Round((debtPayments + payment.Value) * 100.0 / avgIncome, 1) : null;
            var freeAfter = free - payment.Value;
            if (free > 0 && payment <= free / 2 && (debtRatio is null || debtRatio <= 35))
            {
                verdict = "yes";
                headline = "Sí, la cuota encaja";
                reasons.Add($"Pagarías {Eur(payment.Value)} al mes y te seguirían sobrando {Eur(freeAfter)}.");
            }
            else if (free > 0 && payment <= free && (debtRatio is null || debtRatio <= 45))
            {
                verdict = "tight";
                headline = "Puedes, pero te deja muy justo";
                reasons.Add($"La cuota de {Eur(payment.Value)} se come gran parte de lo que ahorras ({Eur(free)} al mes).");
            }
            else
            {
                verdict = "no";
                headline = "La cuota no te cabe";
                reasons.Add(free > 0 && payment <= free
                    ? "Aunque la cuota cabe en tu ahorro mensual, tendrías demasiada parte de tus ingresos comprometida en deudas."
                    : free > 0
                    ? $"La cuota de {Eur(payment.Value)} es mayor que lo que ahorras al mes ({Eur(free)})."
                    : "Ahora mismo no te sobra dinero a final de mes para pagar una cuota.");
            }
            if (debtRatio is { } dr) reasons.Add($"Tus deudas se llevarían el {dr.ToString("0.#", CultureInfo.InvariantCulture).Replace('.', ',')} % de tus ingresos (lo recomendable es no pasar del 35 %).");
            if (totalInterest > 0) reasons.Add($"En intereses pagarías {Eur(totalInterest.Value)} en total.");
        }

        if (payFrom is not null && accountAfter >= 0)
        {
            if (mode == "cash")
                reasons.Insert(0, $"Saldría de {payFrom.Name}: en esa cuenta te quedarían {Eur(accountAfter.Value)}.");
            else if (payment is { } p)
                reasons.Add(balances[payFrom.Id] >= p
                    ? $"Las cuotas saldrían de {payFrom.Name}, que hoy tiene {Eur(balances[payFrom.Id])}."
                    : $"Ojo: {payFrom.Name} tiene {Eur(balances[payFrom.Id])}, menos que una cuota; tendrás que pasarle dinero cada mes.");
        }

        return new FinanceAffordResultDto(verdict, headline, reasons, liquid, liquidAfter, buffer, avgIncome, avgExpense, free,
            payment, totalInterest, monthsToSave, debtRatio, monthsOfData, payFrom?.Name, accountAfter);
    }
}
