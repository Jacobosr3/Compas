using Compas.Api.Models;
using Compas.Api.Services;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;

namespace Compas.Api.Data;

public class CompasDbContext : DbContext, IDataProtectionKeyContext
{
    private readonly CurrentUser _currentUser;

    public CompasDbContext(DbContextOptions<CompasDbContext> options, CurrentUser currentUser) : base(options)
    {
        _currentUser = currentUser;
    }

    /// <summary>Usuario de la sesión; los filtros de consulta lo leen en cada consulta (0 = sin sesión: no se ve nada).</summary>
    private int CurrentUserId => _currentUser.UserId;

    public DbSet<Project> Projects => Set<Project>();
    public DbSet<WorkItem> WorkItems => Set<WorkItem>();
    public DbSet<CalendarEvent> CalendarEvents => Set<CalendarEvent>();
    public DbSet<PlanRun> PlanRuns => Set<PlanRun>();
    public DbSet<PlanEntry> PlanEntries => Set<PlanEntry>();
    public DbSet<GoogleAccount> GoogleAccounts => Set<GoogleAccount>();
    public DbSet<GoogleCalendarSelection> GoogleCalendarSelections => Set<GoogleCalendarSelection>();
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<WorkoutSession> WorkoutSessions => Set<WorkoutSession>();
    public DbSet<TrainingActivity> TrainingActivities => Set<TrainingActivity>();
    public DbSet<DailySteps> DailySteps => Set<DailySteps>();
    public DbSet<Habit> Habits => Set<Habit>();
    public DbSet<HabitLog> HabitLogs => Set<HabitLog>();
    public DbSet<Goal> Goals => Set<Goal>();
    public DbSet<GoalEntry> GoalEntries => Set<GoalEntry>();
    public DbSet<AppleReminder> AppleReminders => Set<AppleReminder>();
    public DbSet<ReminderSync> ReminderSyncs => Set<ReminderSync>();
    public DbSet<ReminderLog> ReminderLogs => Set<ReminderLog>();
    public DbSet<ApiToken> ApiTokens => Set<ApiToken>();
    public DbSet<UserProfile> UserProfiles => Set<UserProfile>();
    public DbSet<BodyMeasurement> BodyMeasurements => Set<BodyMeasurement>();
    public DbSet<LiftGoal> LiftGoals => Set<LiftGoal>();
    public DbSet<TrainingSlot> TrainingSlots => Set<TrainingSlot>();
    public DbSet<ExerciseRule> ExerciseRules => Set<ExerciseRule>();
    public DbSet<MealLog> MealLogs => Set<MealLog>();
    public DbSet<PushDevice> PushDevices => Set<PushDevice>();
    public DbSet<FinanceAccount> FinanceAccounts => Set<FinanceAccount>();
    public DbSet<FinanceCategory> FinanceCategories => Set<FinanceCategory>();
    public DbSet<FinanceTransaction> FinanceTransactions => Set<FinanceTransaction>();
    public DbSet<FinanceBudget> FinanceBudgets => Set<FinanceBudget>();
    public DbSet<FinanceRecurring> FinanceRecurrings => Set<FinanceRecurring>();
    public DbSet<FinanceDebt> FinanceDebts => Set<FinanceDebt>();
    public DbSet<FinanceHolding> FinanceHoldings => Set<FinanceHolding>();
    public DbSet<FinanceRecurringShare> FinanceRecurringShares => Set<FinanceRecurringShare>();
    public DbSet<FinanceTransactionShare> FinanceTransactionShares => Set<FinanceTransactionShare>();

    /// <summary>Claves de Data Protection (ver Program.cs): no pertenecen a ningún usuario.</summary>
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        // Cada cuenta ve solo lo suyo: filtro automático en TODAS las consultas de estas entidades.
        modelBuilder.Entity<Project>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<WorkItem>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<CalendarEvent>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<PlanRun>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<PlanEntry>().HasQueryFilter(x => x.PlanRun!.UserId == CurrentUserId);
        modelBuilder.Entity<GoogleAccount>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<GoogleCalendarSelection>().HasQueryFilter(x => x.UserId == CurrentUserId);

        modelBuilder.Entity<WorkoutSession>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<TrainingActivity>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<DailySteps>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<Habit>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<HabitLog>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<Goal>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<GoalEntry>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<AppleReminder>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<ReminderSync>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<ReminderLog>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<ApiToken>().HasQueryFilter(x => x.UserId == CurrentUserId);

        modelBuilder.Entity<UserProfile>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<BodyMeasurement>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<LiftGoal>().HasQueryFilter(x => x.UserId == CurrentUserId);

        modelBuilder.Entity<TrainingSlot>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<FinanceAccount>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<FinanceRecurringShare>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<FinanceTransactionShare>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<FinanceCategory>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<FinanceTransaction>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<FinanceBudget>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<FinanceRecurring>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<FinanceDebt>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<FinanceHolding>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<ExerciseRule>().HasQueryFilter(x => x.UserId == CurrentUserId);

        modelBuilder.Entity<MealLog>().HasQueryFilter(x => x.UserId == CurrentUserId);
        modelBuilder.Entity<PushDevice>().HasQueryFilter(x => x.UserId == CurrentUserId);

        modelBuilder.Entity<PushDevice>(e =>
        {
            e.HasIndex(d => d.Endpoint).IsUnique();
            e.HasIndex(d => d.UserId);
            e.Property(d => d.Endpoint).IsRequired().HasMaxLength(1000);
            e.Property(d => d.P256dh).IsRequired().HasMaxLength(200);
            e.Property(d => d.Auth).IsRequired().HasMaxLength(100);
            e.Property(d => d.Label).HasMaxLength(100);
        });

        modelBuilder.Entity<MealLog>(e =>
        {
            e.HasIndex(m => new { m.UserId, m.Date });
            e.HasIndex(m => new { m.UserId, m.Status });
            e.Property(m => m.Time).HasMaxLength(5);
            e.Property(m => m.MealType).HasMaxLength(20);
            e.Property(m => m.Note).HasMaxLength(500);
            e.Property(m => m.PhotoContentType).HasMaxLength(50);
            e.Property(m => m.Status).HasConversion<string>().HasMaxLength(20);
            e.Property(m => m.ItemsJson).IsRequired();
            e.Property(m => m.AnalysisNotes).HasMaxLength(1000);
        });

        modelBuilder.Entity<TrainingSlot>(e =>
        {
            e.HasIndex(t => new { t.UserId, t.DayOfWeek });
            e.Property(t => t.StartTime).IsRequired().HasMaxLength(5);
            e.Property(t => t.Label).HasMaxLength(50);
        });

        modelBuilder.Entity<ExerciseRule>(e =>
        {
            e.HasIndex(r => r.UserId);
            e.Property(r => r.ExerciseName).IsRequired().HasMaxLength(200);
            e.Property(r => r.Notes).HasMaxLength(1000);
        });

        // ---- Finanzas ----
        modelBuilder.Entity<FinanceAccount>(e =>
        {
            e.HasIndex(a => a.UserId);
            e.Property(a => a.Name).IsRequired().HasMaxLength(100);
            e.Property(a => a.Type).IsRequired().HasMaxLength(20);
            e.Property(a => a.Currency).IsRequired().HasMaxLength(3);
            e.Property(a => a.Color).IsRequired().HasMaxLength(9);
        });
        modelBuilder.Entity<FinanceCategory>(e =>
        {
            // Único por usuario, tipo y nombre: evita duplicados (también si dos peticiones crean las de partida a la vez).
            e.HasIndex(c => new { c.UserId, c.Kind, c.Name }).IsUnique();
            e.Property(c => c.Name).IsRequired().HasMaxLength(60);
            e.Property(c => c.Kind).IsRequired().HasMaxLength(10);
            e.Property(c => c.Color).IsRequired().HasMaxLength(9);
            e.Property(c => c.Emoji).HasMaxLength(16);
        });
        modelBuilder.Entity<FinanceTransaction>(e =>
        {
            e.HasIndex(t => new { t.UserId, t.Date });
            e.HasIndex(t => t.AccountId);
            e.HasIndex(t => t.CategoryId);
            e.HasIndex(t => t.TransferAccountId);
            // Un recurrente no puede registrarse dos veces el mismo día (aunque lleguen dos peticiones a la vez).
            e.HasIndex(t => new { t.RecurringId, t.Date }).IsUnique().HasFilter("\"RecurringId\" IS NOT NULL");
            e.HasIndex(t => new { t.AccountId, t.ImportHash });
            e.Property(t => t.Kind).IsRequired().HasMaxLength(10);
            e.Property(t => t.Note).HasMaxLength(300);
            e.Property(t => t.ImportHash).HasMaxLength(64);
            e.HasOne(t => t.Account).WithMany().HasForeignKey(t => t.AccountId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(t => t.TransferAccount).WithMany().HasForeignKey(t => t.TransferAccountId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(t => t.Category).WithMany().HasForeignKey(t => t.CategoryId).OnDelete(DeleteBehavior.SetNull);
            e.HasOne<FinanceRecurring>().WithMany().HasForeignKey(t => t.RecurringId).OnDelete(DeleteBehavior.SetNull);
            e.HasIndex(t => t.HoldingId);
            e.Property(t => t.HoldingUnits).HasPrecision(28, 10);
            e.HasOne(t => t.Holding).WithMany().HasForeignKey(t => t.HoldingId).OnDelete(DeleteBehavior.SetNull);
        });
        modelBuilder.Entity<FinanceBudget>(e =>
        {
            e.HasIndex(b => new { b.UserId, b.CategoryId }).IsUnique();
            e.HasIndex(b => b.CategoryId);
            e.HasOne(b => b.Category).WithMany().HasForeignKey(b => b.CategoryId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<FinanceRecurring>(e =>
        {
            e.HasIndex(r => r.UserId);
            e.HasIndex(r => r.AccountId);
            e.HasIndex(r => r.CategoryId);
            e.Property(r => r.Name).IsRequired().HasMaxLength(100);
            e.Property(r => r.Kind).IsRequired().HasMaxLength(10);
            e.Property(r => r.Frequency).IsRequired().HasMaxLength(10);
            e.HasOne(r => r.Account).WithMany().HasForeignKey(r => r.AccountId).OnDelete(DeleteBehavior.Cascade);
            e.HasOne(r => r.Category).WithMany().HasForeignKey(r => r.CategoryId).OnDelete(DeleteBehavior.SetNull);
            // Si se borra la inversión, su aportación periódica deja de tener sentido.
            e.HasIndex(r => r.HoldingId);
            e.HasOne(r => r.Holding).WithMany().HasForeignKey(r => r.HoldingId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<FinanceRecurringShare>(e =>
        {
            e.HasIndex(x => x.RecurringId);
            e.Property(x => x.Name).IsRequired().HasMaxLength(60);
            e.HasOne(x => x.Recurring).WithMany(r => r.Shares).HasForeignKey(x => x.RecurringId).OnDelete(DeleteBehavior.Cascade);
        });
        modelBuilder.Entity<FinanceTransactionShare>(e =>
        {
            e.HasIndex(x => new { x.UserId, x.PaidTransactionId });
            e.HasIndex(x => x.TransactionId);
            e.HasIndex(x => x.PaidTransactionId);
            e.Property(x => x.Name).IsRequired().HasMaxLength(60);
            e.HasOne(x => x.Transaction).WithMany(t => t.Shares).HasForeignKey(x => x.TransactionId).OnDelete(DeleteBehavior.Cascade);
            // Si se borra el ingreso del cobro, la parte vuelve a quedar pendiente.
            e.HasOne(x => x.PaidTransaction).WithMany().HasForeignKey(x => x.PaidTransactionId).OnDelete(DeleteBehavior.SetNull);
        });
        modelBuilder.Entity<FinanceDebt>(e =>
        {
            e.HasIndex(d => d.UserId);
            e.Property(d => d.Name).IsRequired().HasMaxLength(100);
            e.Property(d => d.Notes).HasMaxLength(1000);
        });
        modelBuilder.Entity<FinanceHolding>(e =>
        {
            e.HasIndex(h => h.UserId);
            e.Property(h => h.Name).IsRequired().HasMaxLength(100);
            e.Property(h => h.Kind).IsRequired().HasMaxLength(10);
            e.Property(h => h.Symbol).HasMaxLength(20);
            e.Property(h => h.Quantity).HasPrecision(28, 10);
            e.Property(h => h.UnitPrice).HasPrecision(28, 10);
        });

        modelBuilder.Entity<UserProfile>(e =>
        {
            e.HasIndex(p => p.UserId).IsUnique(); // un perfil por usuario
            e.Property(p => p.Phase).HasConversion<string>().HasMaxLength(20);
            e.Property(p => p.Sex).HasMaxLength(10);
            e.Property(p => p.ActivityLevel).HasMaxLength(20);
            e.Property(p => p.Notes).HasMaxLength(2000);
        });

        modelBuilder.Entity<BodyMeasurement>(e =>
        {
            e.HasIndex(m => new { m.UserId, m.Date }).IsUnique(); // un registro por día
            e.Property(m => m.Notes).HasMaxLength(1000);
        });

        modelBuilder.Entity<LiftGoal>(e =>
        {
            e.HasIndex(g => g.UserId);
            e.Property(g => g.ExerciseName).IsRequired().HasMaxLength(200);
            e.Property(g => g.HevyExerciseTemplateId).HasMaxLength(50);
            e.Property(g => g.Notes).HasMaxLength(1000);
        });

        modelBuilder.Entity<TrainingActivity>(e =>
        {
            e.HasIndex(a => new { a.UserId, a.Date });
            e.Property(a => a.Name).IsRequired().HasMaxLength(80);
            e.Property(a => a.Category).IsRequired().HasMaxLength(20);
            e.Property(a => a.Intensity).IsRequired().HasMaxLength(20);
            e.Property(a => a.BodyFocus).HasMaxLength(20);
            e.Property(a => a.Notes).HasMaxLength(500);
        });

        modelBuilder.Entity<DailySteps>(e => e.HasIndex(x => new { x.UserId, x.Date }).IsUnique());

        modelBuilder.Entity<Habit>(e =>
        {
            e.HasIndex(h => new { h.UserId, h.SortOrder });
            e.Property(h => h.Name).IsRequired().HasMaxLength(60);
            e.Property(h => h.Emoji).IsRequired().HasMaxLength(16);
            e.Property(h => h.Color).IsRequired().HasMaxLength(9);
            e.Property(h => h.Kind).IsRequired().HasMaxLength(10);
            e.Property(h => h.Category).HasMaxLength(30);
            e.Property(h => h.Unit).HasMaxLength(12);
            e.Property(h => h.TimeOfDay).IsRequired().HasMaxLength(10);
            e.Property(h => h.Reminders).HasMaxLength(60);
        });

        modelBuilder.Entity<HabitLog>(e =>
        {
            e.HasIndex(l => new { l.HabitId, l.Date }).IsUnique();
            e.HasIndex(l => new { l.UserId, l.Date });
            e.Property(l => l.Note).HasMaxLength(500);
            e.HasOne<Habit>().WithMany().HasForeignKey(l => l.HabitId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Goal>(e =>
        {
            e.HasIndex(g => new { g.UserId, g.Period, g.StartPeriod });
            e.Property(g => g.Title).IsRequired().HasMaxLength(80);
            e.Property(g => g.Emoji).IsRequired().HasMaxLength(16);
            e.Property(g => g.Period).IsRequired().HasMaxLength(10);
            e.Property(g => g.Unit).HasMaxLength(12);
            e.HasOne<Habit>().WithMany().HasForeignKey(g => g.HabitId).OnDelete(DeleteBehavior.SetNull);
        });

        modelBuilder.Entity<GoalEntry>(e =>
        {
            e.HasIndex(x => new { x.GoalId, x.PeriodStart }).IsUnique();
            e.HasOne<Goal>().WithMany().HasForeignKey(x => x.GoalId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<AppleReminder>(e =>
        {
            e.HasIndex(r => new { r.UserId, r.Key }).IsUnique();
            e.HasIndex(r => new { r.UserId, r.DueDate });
            e.Property(r => r.Key).IsRequired().HasMaxLength(40);
            e.Property(r => r.Title).IsRequired().HasMaxLength(300);
            e.Property(r => r.Notes).HasMaxLength(1000);
            e.Property(r => r.ListName).HasMaxLength(100);
            e.Property(r => r.DueTime).HasMaxLength(5);
        });

        modelBuilder.Entity<ReminderSync>(e => e.HasIndex(r => r.UserId).IsUnique());

        modelBuilder.Entity<ReminderLog>(e =>
        {
            e.HasIndex(r => new { r.UserId, r.Key, r.Date }).IsUnique();
            e.Property(r => r.Key).IsRequired().HasMaxLength(40);
        });

        modelBuilder.Entity<WorkoutSession>(e =>
        {
            e.HasIndex(w => new { w.UserId, w.Date });
            e.HasIndex(w => new { w.UserId, w.Source, w.ExternalId });
            e.Property(w => w.Title).IsRequired().HasMaxLength(200);
            e.Property(w => w.StartTime).HasMaxLength(5);
            e.Property(w => w.Source).HasMaxLength(50);
            e.Property(w => w.ExternalId).HasMaxLength(200);
        });

        modelBuilder.Entity<ApiToken>(e =>
        {
            e.HasIndex(t => t.TokenHash).IsUnique();
            e.Property(t => t.Name).IsRequired().HasMaxLength(100);
            e.Property(t => t.TokenHash).IsRequired().HasMaxLength(64);
            e.Property(t => t.Prefix).IsRequired().HasMaxLength(12);
        });

        modelBuilder.Entity<Project>(e =>
        {
            e.HasIndex(p => p.UserId);
            e.Property(p => p.Name).IsRequired().HasMaxLength(200);
            e.Property(p => p.ColorHex).HasMaxLength(9);
            e.Property(p => p.Status).HasConversion<string>().HasMaxLength(20);
        });

        modelBuilder.Entity<WorkItem>(e =>
        {
            e.HasIndex(w => w.UserId);
            e.Property(w => w.Title).IsRequired().HasMaxLength(300);
            e.Property(w => w.Priority).HasConversion<string>().HasMaxLength(20);
            e.Property(w => w.Status).HasConversion<string>().HasMaxLength(20);

            e.HasOne(w => w.Project)
             .WithMany(p => p.WorkItems)
             .HasForeignKey(w => w.ProjectId)
             .OnDelete(DeleteBehavior.SetNull);

            e.HasOne(w => w.Parent)
             .WithMany(w => w.Subtasks)
             .HasForeignKey(w => w.ParentId)
             .OnDelete(DeleteBehavior.Cascade);

            e.HasIndex(w => w.Status);
            e.HasIndex(w => w.DueDate);
        });

        modelBuilder.Entity<CalendarEvent>(e =>
        {
            e.HasIndex(c => c.UserId);
            e.Property(c => c.Title).IsRequired().HasMaxLength(300);
            e.Property(c => c.Source).HasConversion<string>().HasMaxLength(20);
            e.HasIndex(c => c.StartTime);
            e.Property(c => c.ExternalId).HasMaxLength(1024);
            e.Property(c => c.ExternalCalendarId).HasMaxLength(400);
            e.HasIndex(c => new { c.ExternalCalendarId, c.ExternalId });
        });

        modelBuilder.Entity<GoogleAccount>(e =>
        {
            e.HasIndex(g => g.UserId);
            e.Property(g => g.Email).IsRequired().HasMaxLength(320);
            e.Property(g => g.RefreshToken).IsRequired();
            e.Property(g => g.DefaultCalendarId).HasMaxLength(400);
        });

        modelBuilder.Entity<AppUser>(e =>
        {
            e.ToTable("AppUsers");
            e.Property(u => u.EmailVerified).HasDefaultValue(false);
            e.Property(u => u.Email).IsRequired().HasMaxLength(320);
            e.Property(u => u.DisplayName).HasMaxLength(100);
            e.Property(u => u.GoogleSubject).HasMaxLength(100);
            e.HasIndex(u => u.Email).IsUnique();
            e.HasIndex(u => u.GoogleSubject);
        });

        modelBuilder.Entity<GoogleCalendarSelection>(e =>
        {
            e.Property(g => g.CalendarId).IsRequired().HasMaxLength(400);
            e.Property(g => g.Summary).IsRequired().HasMaxLength(300);
            e.Property(g => g.ColorHex).HasMaxLength(9);
            e.HasIndex(g => new { g.UserId, g.CalendarId }).IsUnique(); // cada usuario tiene su lista de calendarios
        });

        modelBuilder.Entity<PlanRun>(e =>
        {
            e.HasIndex(p => p.UserId);
            e.HasIndex(p => p.PlanDate);
        });

        modelBuilder.Entity<PlanEntry>(e =>
        {
            e.Property(p => p.Kind).HasConversion<string>().HasMaxLength(20);
            e.Property(p => p.Reason).HasMaxLength(500);

            e.HasOne(p => p.PlanRun)
             .WithMany(r => r.Entries)
             .HasForeignKey(p => p.PlanRunId)
             .OnDelete(DeleteBehavior.Cascade);

            e.HasOne(p => p.WorkItem)
             .WithMany()
             .HasForeignKey(p => p.WorkItemId)
             .OnDelete(DeleteBehavior.SetNull);

            e.HasOne(p => p.CalendarEvent)
             .WithMany()
             .HasForeignKey(p => p.CalendarEventId)
             .OnDelete(DeleteBehavior.SetNull);
        });
    }

    // Los registros nuevos se asignan al usuario de la sesión; sin sesión no se puede crear ninguno.
    private void StampOwner()
    {
        foreach (var entry in ChangeTracker.Entries<IUserOwned>().Where(e => e.State == EntityState.Added && e.Entity.UserId == 0))
        {
            var userId = CurrentUserId;
            if (userId == 0) throw new InvalidOperationException("No hay una sesión iniciada para asignar el propietario del nuevo registro.");
            entry.Entity.UserId = userId;
        }
    }

    public override int SaveChanges(bool acceptAllChangesOnSuccess)
    {
        StampOwner();
        return base.SaveChanges(acceptAllChangesOnSuccess);
    }

    public override Task<int> SaveChangesAsync(bool acceptAllChangesOnSuccess, CancellationToken cancellationToken = default)
    {
        StampOwner();
        return base.SaveChangesAsync(acceptAllChangesOnSuccess, cancellationToken);
    }
}
