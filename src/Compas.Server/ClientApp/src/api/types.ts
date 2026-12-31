// Tipos que reflejan exactamente los DTOs del backend (Compas.Api/Dtos).
// Mantenerlos sincronizados si cambian los records de C#.

/** Estado de la sesión y de las opciones de acceso (Compas.Api/Dtos/AuthDtos.cs). */
export interface AuthStatusDto {
  authenticated: boolean;
  email: string | null;
  displayName: string | null;
  registrationOpen: boolean;
  googleConfigured: boolean;
}

export type Priority = "Low" | "Medium" | "High" | "Urgent";
export type ProjectStatus = "Active" | "OnHold" | "Completed" | "Archived";
export type WorkItemStatus =
  | "Pending"
  | "Scheduled"
  | "Completed"
  | "Cancelled";

export type PlanEntryKind =
  | "Task"
  | "CalendarEvent"
  | "Break"
  | "Free";

export interface ProjectDto {
  id: number;
  name: string;
  description: string | null;
  colorHex: string;
  status: ProjectStatus;
  progressPercent: number;
  totalWorkItems: number;
  completedWorkItems: number;
}

export interface CreateProjectDto {
  name: string;
  description?: string | null;
  colorHex?: string | null;
}

export interface UpdateProjectDto {
  name: string;
  description: string | null;
  colorHex: string;
  status: ProjectStatus;
}

export interface WorkItemDto {
  id: number;
  title: string;
  description: string | null;
  projectId: number | null;
  projectName: string | null;
  priority: Priority;
  estimatedHours: number;
  estimatedMinutes: number;
  dueDate: string | null;
  status: WorkItemStatus;
  scheduledStart: string | null;
  scheduledEnd: string | null;
  subtasks: SubtaskDto[];
}

export interface SubtaskDto {
  id: number;
  title: string;
  isCompleted: boolean;
}

export interface CreateWorkItemDto {
  title: string;
  description?: string | null;
  projectId?: number | null;
  priority: Priority;
  estimatedHours: number;
  estimatedMinutes: number;
  dueDate?: string | null;
}

export interface UpdateWorkItemDto {
  title: string;
  description: string | null;
  projectId: number | null;
  priority: Priority;
  estimatedHours: number;
  estimatedMinutes: number;
  dueDate: string | null;
  status: WorkItemStatus;
}

export interface CalendarEventDto {
  id: number;
  title: string;
  startTime: string;
  endTime: string;
  isAllDay: boolean;
  notes: string | null;
  /** "Manual" o "Import" (traído de Google Calendar). */
  source: string;
  /** El evento está vinculado a Google Calendar: los cambios se guardan también allí. */
  googleLinked: boolean;
  /** Aviso al crear: el evento se guardó en Compás pero no se pudo crear en Google. */
  syncWarning?: string | null;
  /** Color (#rrggbb) del calendario de Google del evento; null si no está vinculado a Google. */
  colorHex?: string | null;
  /** Id del calendario de Google donde está el evento; null si solo existe en Compás. */
  calendarId?: string | null;
}

export interface GoogleCalendarDto {
  id: string;
  summary: string;
  colorHex: string | null;
  isPrimary: boolean;
  selected: boolean;
  /** Se pueden crear y editar eventos en este calendario. */
  canEdit: boolean;
}

export interface GoogleStatusDto {
  /** Hay credenciales de Google configuradas en la API. */
  configured: boolean;
  connected: boolean;
  email: string | null;
  lastSyncAt: string | null;
  lastSyncError: string | null;
  /** La cuenta dio permiso para crear y editar eventos (no solo leerlos). */
  canWrite: boolean;
  /** Calendario donde se crean los eventos nuevos de Compás. */
  defaultCalendarId: string | null;
  calendars: GoogleCalendarDto[];
}

export interface CreateCalendarEventDto {
  title: string;
  startTime: string;
  endTime: string;
  isAllDay: boolean;
  notes?: string | null;
  /** Calendario de Google donde crearlo: omitido = el de por defecto; "" = solo en Compás. */
  calendarId?: string | null;
}

export interface PlanEntryDto {
  id: number;
  kind: PlanEntryKind;
  title: string;
  start: string;
  end: string;
  projectName: string | null;
  priority: Priority | null;
  reason: string | null;
  wasRescheduled: boolean;
  isCurrent: boolean;
  workItemId: number | null;
  calendarEventId: number | null;
}

export interface DailyPlanDto {
  date: string;
  generatedAt: string;
  entries: PlanEntryDto[];
  nowEntry: PlanEntryDto | null;
}

export interface WorkoutSetDto {
  type: string;
  weightKg: number | null;
  reps: number | null;
}

export interface WorkoutExerciseDto {
  name: string;
  notes: string | null;
  sets: WorkoutSetDto[];
}

export interface WorkoutSessionDto {
  id: number;
  title: string;
  /** Día en formato yyyy-MM-dd. */
  date: string;
  /** Hora de inicio HH:mm (con ella la sesión está también en el calendario); null = solo el día. */
  startTime: string | null;
  durationMinutes: number | null;
  notes: string | null;
  completed: boolean;
  source: string | null;
  externalId: string | null;
  exercises: WorkoutExerciseDto[];
}

export interface ApiTokenDto {
  id: number;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface CreatedApiTokenDto {
  token: ApiTokenDto;
  /** Token en claro: solo se recibe al crearlo. */
  value: string;
  mcpUrl: string;
  /** Solo en los tokens de captura rápida: dirección a la que el atajo envía la foto. */
  quickMealUrl?: string | null;
  /** Solo en tokens del atajo de gastos: dirección para apuntar gastos. */
  quickExpenseUrl?: string | null;
}

export type NutritionPhase = "Bulk" | "Maintenance" | "Cut";

export interface UserProfileDto {
  heightCm: number | null;
  birthDate: string | null;
  sex: string | null;
  activityLevel: string | null;
  phase: NutritionPhase;
  phaseStartDate: string | null;
  targetWeightKg: number | null;
  targetDate: string | null;
  notes: string | null;
}

export interface BodyMeasurementDto {
  id: number;
  date: string;
  weightKg: number | null;
  bodyFatPct: number | null;
  waistCm: number | null;
  chestCm: number | null;
  hipCm: number | null;
  armCm: number | null;
  thighCm: number | null;
  notes: string | null;
}

export interface LiftGoalDto {
  id: number;
  exerciseName: string;
  hevyExerciseTemplateId: string | null;
  targetWeightKg: number;
  targetReps: number;
  targetDate: string | null;
  notes: string | null;
  achieved: boolean;
}

export interface TrainingSlotDto {
  id: number;
  /** 1 = lunes ... 7 = domingo. */
  dayOfWeek: number;
  startTime: string;
  durationMinutes: number;
  label: string | null;
}

export interface TrainingSlotInput {
  dayOfWeek: number;
  startTime: string;
  durationMinutes?: number | null;
  label?: string | null;
}

export interface ExerciseRuleDto {
  id: number;
  exerciseName: string;
  repMin: number;
  repMax: number;
  incrementKg: number;
  notes: string | null;
}

export interface ExerciseRuleInput {
  exerciseName: string;
  repMin: number;
  repMax: number;
  incrementKg: number;
  notes?: string | null;
}

export interface ProfileOverviewDto {
  profile: UserProfileDto;
  measurements: BodyMeasurementDto[];
  liftGoals: LiftGoalDto[];
  trainingSlots: TrainingSlotDto[];
  exerciseRules: ExerciseRuleDto[];
}

/** Actualización parcial: solo se cambian los campos con valor. */
export interface UpdateProfileInput {
  heightCm?: number | null;
  birthDate?: string | null;
  sex?: string | null;
  activityLevel?: string | null;
  phase?: NutritionPhase | null;
  phaseStartDate?: string | null;
  targetWeightKg?: number | null;
  targetDate?: string | null;
  notes?: string | null;
}

export interface BodyMeasurementInput {
  date: string;
  weightKg?: number | null;
  bodyFatPct?: number | null;
  waistCm?: number | null;
  chestCm?: number | null;
  hipCm?: number | null;
  armCm?: number | null;
  thighCm?: number | null;
  notes?: string | null;
}

export interface LiftGoalInput {
  exerciseName: string;
  targetWeightKg: number;
  targetReps?: number | null;
  hevyExerciseTemplateId?: string | null;
  targetDate?: string | null;
  notes?: string | null;
  achieved?: boolean | null;
}

export type MealStatus = "Pending" | "Proposed" | "Confirmed";
export type MealType = "breakfast" | "lunch" | "snack" | "dinner" | "other";

export interface MealItemDto {
  name: string;
  quantity: string | null;
  calories: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
}

export interface MealDto {
  id: number;
  date: string;
  time: string | null;
  mealType: MealType | null;
  note: string | null;
  hasPhoto: boolean;
  status: MealStatus;
  items: MealItemDto[];
  totalCalories: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  analysisNotes: string | null;
  createdAt: string;
  analyzedAt: string | null;
  confirmedAt: string | null;
}

export interface MealCreateInput {
  date: string;
  time?: string | null;
  mealType?: MealType | null;
  note?: string | null;
  /** Foto ya reducida, en base64 sin prefijo `data:`. */
  photoBase64?: string | null;
  photoContentType?: string | null;
  /** Alimentos con calorías y macros puestos a mano: la comida se guarda ya confirmada. */
  items?: MealItemDto[] | null;
}

export interface MealConfirmInput {
  items?: MealItemDto[] | null;
  mealType?: MealType | null;
  date?: string | null;
  time?: string | null;
  note?: string | null;
}

export interface NutritionDayDto {
  date: string;
  meals: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  /** kcal de otros entrenamientos ese día y objetivo de ese día (base + actividad). */
  activityCalories: number;
  targetCalories: number | null;
}

export interface NutritionTargetsDto {
  weightKg: number | null;
  bmr: number | null;
  maintenanceCalories: number | null;
  targetCalories: number | null;
  phase: NutritionPhase;
  note: string | null;
  /** Gramos objetivo al día (null si faltan datos del perfil). */
  proteinTargetG: number | null;
  carbsTargetG: number | null;
  fatTargetG: number | null;
  /** "manual" si los gramos se fijaron a mano en el perfil; si no, "auto". */
  macroSource: "auto" | "manual";
  /** Gramos calculados automáticamente (null si faltan datos del perfil). */
  autoProteinTargetG: number | null;
  autoCarbsTargetG: number | null;
  autoFatTargetG: number | null;
  /** Día del objetivo (yyyy-MM-dd) y kcal de sus otros entrenamientos, ya sumadas a targetCalories (y a hidratos). */
  date?: string | null;
  activityCalories?: number;
  activities?: string[] | null;
  baseTargetCalories?: number | null;
}

export interface MacroTargetsInput {
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export interface NutritionSummaryDto {
  from: string;
  to: string;
  days: NutritionDayDto[];
  averageCalories: number;
  pendingMeals: number;
  proposedMeals: number;
  targets: NutritionTargetsDto;
}

export interface PushStatusDto {
  configured: boolean;
  publicKey: string | null;
  devices: number;
}

export interface PushSubscribeInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  label?: string | null;
}

// ---------------- Finanzas (importes en céntimos, fechas yyyy-MM-dd) ----------------

export type FinanceAccountType = "cash" | "bank" | "savings" | "investment" | "other";
export type FinanceTxKind = "expense" | "income" | "transfer";
export type FinanceCategoryKind = "expense" | "income";
export type FinanceFrequency = "weekly" | "monthly" | "yearly";
export type FinanceHoldingKind = "stock" | "fund" | "etf" | "crypto" | "savings" | "other";

export interface FinanceAccountDto {
  id: number;
  name: string;
  type: FinanceAccountType;
  currency: string;
  initialBalanceCents: number;
  balanceCents: number;
  color: string;
  isArchived: boolean;
  sortOrder: number;
}
export interface FinanceAccountInput {
  name: string;
  type: FinanceAccountType;
  initialBalanceCents: number;
  color?: string | null;
  isArchived?: boolean | null;
  sortOrder?: number | null;
}

export interface FinanceCategoryDto {
  id: number;
  name: string;
  kind: FinanceCategoryKind;
  color: string;
  emoji: string | null;
  isArchived: boolean;
}
export interface FinanceCategoryInput {
  name: string;
  kind: FinanceCategoryKind;
  color?: string | null;
  emoji?: string | null;
  isArchived?: boolean | null;
}

export interface FinanceTransactionDto {
  id: number;
  accountId: number;
  accountName: string;
  date: string;
  amountCents: number;
  kind: FinanceTxKind;
  categoryId: number | null;
  categoryName: string | null;
  categoryColor: string | null;
  categoryEmoji: string | null;
  transferAccountId: number | null;
  transferAccountName: string | null;
  note: string | null;
  recurringId: number | null;
  /** Aportación a una inversión: sale de la cuenta y compra participaciones de holdingName. */
  holdingId: number | null;
  holdingName: string | null;
  isInvestment: boolean;
}
export interface FinanceTransactionInput {
  accountId: number;
  date: string;
  amountCents: number;
  /** "investment" solo al crear: aportación a holdingId (se guarda como transferencia hacia la inversión). */
  kind: FinanceTxKind | "investment";
  holdingId?: number | null;
  categoryId: number | null;
  transferAccountId: number | null;
  note: string | null;
  /** Solo gastos. Sin enviar: el reparto no cambia; vacío: se quita. */
  shares?: { name: string; amountCents: number }[];
}
export interface FinanceTransactionFilter {
  from?: string;
  to?: string;
  accountId?: number;
  categoryId?: number;
  kind?: FinanceTxKind;
  q?: string;
  limit?: number;
}

export interface FinanceImportRow {
  date: string;
  /** Con signo: negativo = gasto. */
  amountCents: number;
  note: string | null;
  categoryId: number | null;
}
export interface FinanceImportResult {
  imported: number;
  skipped: number;
}

export interface FinanceBudgetDto {
  id: number;
  categoryId: number;
  categoryName: string;
  categoryColor: string;
  categoryEmoji: string | null;
  monthlyLimitCents: number;
  spentCents: number;
  /** Lo que sobró (+) o faltó (−) en los tramos anteriores. Disponible = monthlyLimitCents + carryCents. */
  carryCents: number;
  /** Tramo del presupuesto (yyyy-MM-dd, ambos incluidos): de nómina a nómina si periodFromPayday, si no el mes. */
  periodStart: string;
  periodEnd: string;
  periodFromPayday: boolean;
  /** Se reinició en este tramo: no cuenta lo de los anteriores. */
  isReset?: boolean;
}

export interface FinanceRecurringDto {
  id: number;
  name: string;
  amountCents: number;
  kind: FinanceRecurringKind;
  accountId: number;
  accountName: string;
  categoryId: number | null;
  categoryName: string | null;
  categoryColor: string | null;
  categoryEmoji: string | null;
  frequency: FinanceFrequency;
  anchorDay: number;
  nextDate: string;
  isActive: boolean;
  monthlyEquivalentCents: number;
  /** Personas con las que se comparte (vacío si no es compartido). */
  shares: FinanceShareInput[];
  /** Lo que pagas tú: el total menos las partes de los demás. */
  myShareCents: number;
  /** Solo en aportaciones (kind "investment"): la inversión que recibe el dinero. */
  holdingId: number | null;
  holdingName: string | null;
}
/** Un recurrente puede ser un gasto, un ingreso o una aportación periódica a una inversión. */
export type FinanceRecurringKind = FinanceCategoryKind | "investment";
export interface FinanceShareInput {
  name: string;
  amountCents: number;
}
/** Lo que te debe una persona de un gasto compartido ya registrado. */
export interface FinanceShareItemDto {
  id: number;
  transactionId: number;
  name: string;
  amountCents: number;
  date: string;
  concept: string;
  recurringId: number | null;
  accountId: number;
  accountName: string;
  paid: boolean;
  paidTransactionId: number | null;
  paidDate: string | null;
}
export interface FinanceRecurringInput {
  name: string;
  amountCents: number;
  kind: FinanceRecurringKind;
  accountId: number;
  categoryId: number | null;
  frequency: FinanceFrequency;
  nextDate: string;
  isActive?: boolean | null;
  shares?: FinanceShareInput[] | null;
  holdingId?: number | null;
}

export interface FinanceDebtDto {
  id: number;
  name: string;
  outstandingCents: number;
  interestRatePct: number;
  monthlyPaymentCents: number;
  notes: string | null;
  monthsLeft: number | null;
  updatedAt: string;
}
export interface FinanceDebtInput {
  name: string;
  outstandingCents: number;
  interestRatePct: number;
  monthlyPaymentCents: number;
  notes: string | null;
}

export interface FinanceHoldingDto {
  id: number;
  name: string;
  kind: FinanceHoldingKind;
  symbol: string | null;
  quantity: number;
  costBasisCents: number;
  unitPrice: number;
  valueCents: number;
  gainCents: number;
  priceUpdatedAt: string;
  /** Solo en cuentas remuneradas (kind = savings). */
  annualRatePct?: number | null;
  monthlyInterestCents?: number | null;
}
export interface FinanceHoldingInput {
  name: string;
  kind: FinanceHoldingKind;
  symbol: string | null;
  quantity: number;
  costBasisCents: number;
  unitPrice: number;
  annualRatePct?: number | null;
}

export interface FinanceUpcomingDto {
  recurringId: number;
  name: string;
  date: string;
  amountCents: number;
  kind: FinanceRecurringKind;
  categoryEmoji: string | null;
}
export interface FinanceHistoryPointDto {
  month: string;
  netWorthCents: number;
}
export interface FinanceCategorySpendDto {
  categoryId: number | null;
  name: string;
  color: string;
  emoji: string | null;
  amountCents: number;
}
export interface FinanceOverviewDto {
  hasData: boolean;
  netWorthCents: number;
  assetsCents: number;
  liabilitiesCents: number;
  liquidCents: number;
  accountsCents: number;
  investmentsCents: number;
  debtsCents: number;
  month: string;
  monthIncomeCents: number;
  monthExpenseCents: number;
  avgMonthlyIncomeCents: number;
  avgMonthlyExpenseCents: number;
  monthsOfData: number;
  accounts: FinanceAccountDto[];
  budgets: FinanceBudgetDto[];
  upcoming: FinanceUpcomingDto[];
  history: FinanceHistoryPointDto[];
  monthByCategory: FinanceCategorySpendDto[];
  recurringPosted: number;
  pendingSharesCents: number;
  pendingSharesCount: number;
  /** Inicio del periodo del resumen (yyyy-MM-dd): la última nómina si periodFromPayday, si no el día 1 del mes. */
  periodStart: string;
  periodFromPayday: boolean;
  /** Patrimonio justo antes de ese periodo, para la diferencia «de nómina a nómina». */
  netWorthAtPeriodStartCents: number;
}

export interface FinanceAffordInput {
  priceCents: number;
  mode: "cash" | "financed";
  months?: number | null;
  interestRatePct?: number | null;
  bufferMonths?: number | null;
  /** Cuenta de la que saldría el dinero; sin ella, todo el dinero disponible. */
  accountId?: number | null;
}
export interface FinanceAffordResultDto {
  verdict: "yes" | "tight" | "no";
  headline: string;
  reasons: string[];
  liquidCents: number;
  liquidAfterCents: number;
  bufferCents: number;
  avgMonthlyIncomeCents: number;
  avgMonthlyExpenseCents: number;
  monthlyFreeCents: number;
  monthlyPaymentCents: number | null;
  totalInterestCents: number | null;
  monthsToSave: number | null;
  debtRatioPct: number | null;
  monthsOfData: number;
  accountName?: string | null;
  /** Lo que quedaría en esa cuenta tras pagarlo al contado. */
  accountAfterCents?: number | null;
}

export type ActivityCategory = "cardio" | "team" | "racket" | "bodyweight" | "combat" | "outdoor" | "mobility" | "other";
export type ActivityIntensity = "light" | "moderate" | "vigorous";
export type ActivityFocus = "legs" | "upper" | "full" | "core";

/** Entrenamiento que no es de pesas (los de pesas vienen de Hevy). */
export interface TrainingActivityDto {
  id: number;
  date: string;
  name: string;
  category: ActivityCategory;
  durationMinutes: number;
  intensity: ActivityIntensity;
  bodyFocus: ActivityFocus | null;
  distanceKm: number | null;
  /** kcal netas (por encima del reposo); caloriesManual si las puso el usuario. */
  calories: number;
  caloriesManual: boolean;
  notes: string | null;
}

export interface TrainingActivityInput {
  date: string;
  name: string;
  category: ActivityCategory;
  durationMinutes: number;
  intensity: ActivityIntensity;
  bodyFocus?: ActivityFocus | null;
  distanceKm?: number | null;
  /** null = estimarlas. */
  calories?: number | null;
  notes?: string | null;
}

// ---------------- Hábitos ----------------
export type HabitKind = "build" | "quit";
export type HabitTime = "any" | "morning" | "afternoon" | "night";

export interface HabitDto {
  id: number;
  name: string;
  emoji: string;
  color: string;
  kind: HabitKind;
  category: string | null;
  /** Objetivo diario (construir) o máximo permitido (dejar). */
  target: number;
  unit: string | null;
  step: number;
  timeOfDay: HabitTime;
  /** Bit 0 = lunes … bit 6 = domingo. */
  daysMask: number;
  sortOrder: number;
  startDate: string;
  streak: number;
  /** yyyy-MM-dd → contador (solo los días con algo apuntado de la semana pedida). */
  counts: Record<string, number>;
  notes: Record<string, string>;
  /** Horas de aviso ("HH:mm"). */
  reminders: string[];
}

export interface HabitInput {
  name: string;
  emoji?: string;
  color?: string;
  kind?: HabitKind;
  category?: string | null;
  target: number;
  unit?: string | null;
  step?: number;
  timeOfDay?: HabitTime;
  daysMask?: number;
  reminders?: string[];
}

export interface HabitDayDto {
  date: string;
  total: number;
  done: number;
}

export interface HabitWeekDto {
  start: string;
  today: string;
  days: HabitDayDto[];
  habits: HabitDto[];
}

export interface HabitStatsDto {
  currentStreak: number;
  bestStreak: number;
  daysDone: number;
  daysScheduled30: number;
  daysDone30: number;
  last35: { date: string; count: number; scheduled: boolean; done: boolean }[];
}

export type GoalPeriod = "week" | "month" | "year";

/** Objetivo en un periodo. Con hábito: value = días cumplidos, target = días necesarios, planned = días que tocaba. */
export interface GoalDto {
  id: number;
  title: string;
  emoji: string;
  period: GoalPeriod;
  recurring: boolean;
  startPeriod: string;
  habitId: number | null;
  habitName: string | null;
  habitEmoji: string | null;
  habitColor: string | null;
  thresholdPct: number;
  target: number;
  unit: string | null;
  value: number;
  planned: number;
  done: boolean;
  failed: boolean;
}

export interface GoalPeriodDto {
  period: GoalPeriod;
  start: string;
  end: string;
  today: string;
  goals: GoalDto[];
}

export interface GoalInput {
  title: string;
  emoji?: string;
  period: GoalPeriod;
  recurring: boolean;
  startDate?: string;
  habitId?: number | null;
  thresholdPct?: number;
  target?: number;
  unit?: string | null;
}

/** Recordatorio de la app Recordatorios del iPhone (copiado por el atajo). dueDate yyyy-MM-dd, dueTime HH:mm. */
export interface AppleReminderDto {
  id: number;
  title: string;
  notes: string | null;
  listName: string | null;
  dueDate: string | null;
  dueTime: string | null;
  isCompleted: boolean;
}

export interface AppleRemindersDto {
  lastSyncAt: string | null;
  items: AppleReminderDto[];
}

export interface StepsDayDto {
  date: string;
  steps: number | null;
  calories: number;
}

export interface StepsOverviewDto {
  baseline: number;
  lastSyncAt: string | null;
  days: StepsDayDto[];
}
