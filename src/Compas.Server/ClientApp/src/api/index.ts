import { api } from "./client";
import type { StepsOverviewDto,
  HabitInput,
  HabitStatsDto,
  HabitWeekDto,
  ProjectDto,
  CreateProjectDto,
  UpdateProjectDto,
  WorkItemDto,
  CreateWorkItemDto,
  UpdateWorkItemDto,
  CalendarEventDto,
  CreateCalendarEventDto,
  DailyPlanDto,
  WorkItemStatus,
  SubtaskDto,
  GoogleStatusDto,
  AuthStatusDto,
  WorkoutSessionDto,
  ApiTokenDto,
  CreatedApiTokenDto,
  ProfileOverviewDto,
  UserProfileDto,
  UpdateProfileInput,
  BodyMeasurementDto,
  BodyMeasurementInput,
  LiftGoalDto,
  LiftGoalInput,
  TrainingSlotDto,
  TrainingSlotInput,
  ExerciseRuleDto,
  ExerciseRuleInput,
  MealDto,
  MealCreateInput,
  MealConfirmInput,
  PushStatusDto,
  PushSubscribeInput,
  NutritionSummaryDto,
  NutritionTargetsDto,
  ActivityCategory,
  TrainingActivityDto,
  TrainingActivityInput,
  MacroTargetsInput,
  FinanceOverviewDto,
  FinanceAccountDto,
  FinanceAccountInput,
  FinanceCategoryDto,
  FinanceCategoryInput,
  FinanceTransactionDto,
  FinanceTransactionInput,
  FinanceTransactionFilter,
  FinanceImportRow,
  FinanceImportResult,
  FinanceBudgetDto,
  FinanceRecurringDto,
  FinanceRecurringInput,
  FinanceDebtDto,
  FinanceDebtInput,
  FinanceHoldingDto,
  FinanceHoldingInput,
  FinanceAffordInput,
  FinanceAffordResultDto,
  FinanceShareItemDto,
  GoalInput,
  GoalPeriod,
  GoalPeriodDto,
  AppleRemindersDto,
} from "./types";

export const authApi = {
  status: () => api.get<AuthStatusDto>("/api/auth/status"),
  login: (email: string, password: string, remember: boolean) =>
    api.post<AuthStatusDto>("/api/auth/login", { email, password, remember }),
  register: (email: string, password: string, displayName: string, remember: boolean) =>
    api.post<AuthStatusDto>("/api/auth/register", { email, password, displayName: displayName || null, remember }),
  logout: () => api.post<void>("/api/auth/logout"),
  /** Devuelve la dirección de Google a la que navegar para iniciar sesión; al terminar se vuelve a `returnUrl`. */
  googleStart: (returnUrl: string, remember: boolean) =>
    api.post<{ url: string }>("/api/auth/google", { returnUrl, remember }),
};

export const projectsApi = {
  list: () => api.get<ProjectDto[]>("/api/projects"),
  get: (id: number) => api.get<ProjectDto>(`/api/projects/${id}`),
  create: (dto: CreateProjectDto) => api.post<ProjectDto>("/api/projects", dto),
  update: (id: number, dto: UpdateProjectDto) => api.put<void>(`/api/projects/${id}`, dto),
  remove: (id: number) => api.delete<void>(`/api/projects/${id}`),
};

export const workItemsApi = {
  list: (status?: WorkItemStatus, projectId?: number) => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (projectId !== undefined) params.set("projectId", String(projectId));
    const qs = params.toString();
    return api.get<WorkItemDto[]>(`/api/workitems${qs ? `?${qs}` : ""}`);
  },
  inbox: () => api.get<WorkItemDto[]>("/api/workitems/inbox"),
  get: (id: number) => api.get<WorkItemDto>(`/api/workitems/${id}`),
  create: (dto: CreateWorkItemDto) => api.post<WorkItemDto>("/api/workitems", dto),
  update: (id: number, dto: UpdateWorkItemDto) => api.put<void>(`/api/workitems/${id}`, dto),
  remove: (id: number) => api.delete<void>(`/api/workitems/${id}`),
  addSubtask: (id: number, title: string) =>
    api.post<SubtaskDto>(`/api/workitems/${id}/subtasks`, { title }),
  updateSubtask: (id: number, subtaskId: number, title: string, isCompleted: boolean) =>
    api.put<void>(`/api/workitems/${id}/subtasks/${subtaskId}`, { title, isCompleted }),
  reorderSubtasks: (id: number, subtaskIds: number[]) =>
    api.put<void>(`/api/workitems/${id}/subtasks/order`, { subtaskIds }),
  removeSubtask: (id: number, subtaskId: number) =>
    api.delete<void>(`/api/workitems/${id}/subtasks/${subtaskId}`),
};

export const calendarEventsApi = {
  list: (date?: string) => api.get<CalendarEventDto[]>(`/api/calendarevents${date ? `?date=${date}` : ""}`),
  /** Eventos de un rango de días (ambos incluidos), por ejemplo una semana. */
  range: (from: string, to: string) => api.get<CalendarEventDto[]>(`/api/calendarevents?from=${from}&to=${to}`),
  get: (id: number) => api.get<CalendarEventDto>(`/api/calendarevents/${id}`),
  create: (dto: CreateCalendarEventDto) => api.post<CalendarEventDto>("/api/calendarevents", dto),
  update: (id: number, dto: CreateCalendarEventDto) => api.put<CalendarEventDto>(`/api/calendarevents/${id}`, dto),
  remove: (id: number) => api.delete<void>(`/api/calendarevents/${id}`),
};

export const googleApi = {
  status: () => api.get<GoogleStatusDto>("/api/google/status"),
  /** Devuelve la dirección de Google a la que enviar al usuario para elegir cuenta. */
  connect: (returnUrl: string) => api.post<{ url: string }>("/api/google/connect", { returnUrl }),
  refreshCalendars: () => api.post<GoogleStatusDto>("/api/google/calendars/refresh"),
  saveSelection: (calendarIds: string[]) => api.put<GoogleStatusDto>("/api/google/calendars", { calendarIds }),
  sync: () => api.post<GoogleStatusDto>("/api/google/sync"),
  /** Sincroniza solo si hace falta (la API lo decide) y devuelve el estado; para el refresco automático. */
  refresh: () => api.post<GoogleStatusDto>("/api/google/refresh"),
  /** Calendario de Google donde se crean los eventos nuevos de Compás. */
  setTarget: (calendarId: string) => api.put<GoogleStatusDto>("/api/google/target", { calendarId }),
  disconnect: () => api.delete<GoogleStatusDto>("/api/google"),
};

function plannerQuery(minutes?: number, projectIds?: number[]): string {
  const params = new URLSearchParams();
  if (minutes) params.set("minutes", String(minutes));
  projectIds?.forEach((id) => params.append("projectIds", String(id)));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export const plannerApi = {
  today: () => api.get<DailyPlanDto>("/api/planner/today"),
  // `minutes`: tiempo máximo a dedicar a tareas; sin él se rellena todo el día.
  generate: (minutes?: number, date?: string) => {
    const params = new URLSearchParams();
    if (date) params.set("date", date);
    if (minutes) params.set("minutes", String(minutes));
    const qs = params.toString();
    return api.post<DailyPlanDto>(`/api/planner/generate${qs ? `?${qs}` : ""}`);
  },
  // `projectIds`: solo tareas de esos proyectos (0 = sin proyecto); vacío = todos.
  replan: (minutes?: number, projectIds?: number[]) =>
    api.post<DailyPlanDto>(`/api/planner/replan${plannerQuery(minutes, projectIds)}`),
  clear: () => api.post<DailyPlanDto>("/api/planner/clear"),
  // Programa lo que queda de la semana (hasta el domingo); `projectIds` como en replan.
  week: (projectIds?: number[]) => api.post<DailyPlanDto>(`/api/planner/week${plannerQuery(undefined, projectIds)}`),
  reorder: (workItemIds: number[], minutes?: number, projectIds?: number[]) =>
    api.post<DailyPlanDto>(`/api/planner/reorder${plannerQuery(minutes, projectIds)}`, { workItemIds }),
};

export const workoutsApi = {
  list: (from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    return api.get<WorkoutSessionDto[]>(`/api/workouts${qs ? `?${qs}` : ""}`);
  },
  setCompleted: (id: number, completed: boolean) => api.put<void>(`/api/workouts/${id}/completed`, { completed }),
  remove: (id: number) => api.delete<void>(`/api/workouts/${id}`),
};

/** Tokens personales del conector MCP con el que una automatización de Claude escribe en Compás. */
export const tokensApi = {
  list: () => api.get<ApiTokenDto[]>("/api/tokens"),
  create: (name: string) => api.post<CreatedApiTokenDto>("/api/tokens", { name }),
  /** Token de captura rápida (atajo del móvil): solo permite subir comidas con foto. */
  createQuick: (name: string) => api.post<CreatedApiTokenDto>("/api/tokens", { name, kind: "quick" }),
  /** Token del atajo de gastos (iPhone): solo permite apuntar gastos y leer nombres de categorías y cuentas. */
  createExpense: (name: string) => api.post<CreatedApiTokenDto>("/api/tokens", { name, kind: "expense" }),
  /** Token de los widgets del iPhone: solo lectura (kcal de hoy, saldos y últimos movimientos). */
  createWidget: (name: string) => api.post<CreatedApiTokenDto>("/api/tokens", { name, kind: "widget" }),
  revoke: (id: number) => api.delete<void>(`/api/tokens/${id}`),
};

/** Notificaciones push: estado del servidor, alta/baja de este dispositivo y aviso de prueba. */
export const pushApi = {
  status: () => api.get<PushStatusDto>("/api/push"),
  subscribe: (dto: PushSubscribeInput) => api.post<void>("/api/push/subscribe", dto),
  unsubscribe: (endpoint: string) => api.post<void>("/api/push/unsubscribe", { endpoint }),
  test: () => api.post<{ sent: number }>("/api/push/test"),
};

/** Perfil, medidas corporales y objetivos de fuerza (los lee la automatización de Claude para programar los pesos). */
export const profileApi = {
  get: () => api.get<ProfileOverviewDto>("/api/profile"),
  update: (dto: UpdateProfileInput) => api.put<UserProfileDto>("/api/profile", dto),
  logMeasurement: (dto: BodyMeasurementInput) => api.post<BodyMeasurementDto>("/api/profile/measurements", dto),
  removeMeasurement: (id: number) => api.delete<void>(`/api/profile/measurements/${id}`),
  upsertLiftGoal: (dto: LiftGoalInput) => api.put<LiftGoalDto>("/api/profile/lift-goals", dto),
  removeLiftGoal: (id: number) => api.delete<void>(`/api/profile/lift-goals/${id}`),
  /** Sustituye todos los huecos semanales de entreno. */
  setTrainingSlots: (slots: TrainingSlotInput[]) => api.put<TrainingSlotDto[]>("/api/profile/training-slots", slots),
  upsertExerciseRules: (rules: ExerciseRuleInput[]) => api.put<ExerciseRuleDto[]>("/api/profile/exercise-rules", rules),
  removeExerciseRule: (id: number) => api.delete<void>(`/api/profile/exercise-rules/${id}`),
};

/** Comidas con foto: Claude estima alimentos y calorías por el conector MCP y el usuario las confirma aquí. */
export const mealsApi = {
  list: (from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    return api.get<MealDto[]>(`/api/meals${qs ? `?${qs}` : ""}`);
  },
  create: (dto: MealCreateInput) => api.post<MealDto>("/api/meals", dto),
  confirm: (id: number, dto: MealConfirmInput) => api.put<MealDto>(`/api/meals/${id}/confirm`, dto),
  reanalyze: (id: number) => api.post<MealDto>(`/api/meals/${id}/reanalyze`),
  updateNote: (id: number, note: string, reanalyze = false) => api.put<MealDto>(`/api/meals/${id}/note`, { note, reanalyze }),
  remove: (id: number) => api.delete<void>(`/api/meals/${id}`),
  photoUrl: (id: number) => `/api/meals/${id}/photo`,
  summary: (from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    return api.get<NutritionSummaryDto>(`/api/meals/summary${qs ? `?${qs}` : ""}`);
  },
  /** Objetivo calórico y de macros (automático o manual). */
  targets: () => api.get<NutritionTargetsDto>("/api/meals/targets"),
  dayTargets: (date: string) => api.get<NutritionTargetsDto>(`/api/meals/targets?date=${date}`),
  /** Fija los gramos a mano (modo manual). */
  setTargets: (dto: MacroTargetsInput) => api.put<NutritionTargetsDto>("/api/meals/targets", dto),
  /** Vuelve a los macros automáticos. */
  resetTargets: () => api.delete<NutritionTargetsDto>("/api/meals/targets"),
};

const F = "/api/finance";

export const financeApi = {
  overview: () => api.get<FinanceOverviewDto>(`${F}/overview`),
  afford: (input: FinanceAffordInput) => api.post<FinanceAffordResultDto>(`${F}/afford`, input),

  accounts: () => api.get<FinanceAccountDto[]>(`${F}/accounts`),
  createAccount: (input: FinanceAccountInput) => api.post<FinanceAccountDto>(`${F}/accounts`, input),
  updateAccount: (id: number, input: FinanceAccountInput) => api.put<FinanceAccountDto>(`${F}/accounts/${id}`, input),
  deleteAccount: (id: number) => api.delete<void>(`${F}/accounts/${id}`),

  categories: () => api.get<FinanceCategoryDto[]>(`${F}/categories`),
  createCategory: (input: FinanceCategoryInput) => api.post<FinanceCategoryDto>(`${F}/categories`, input),
  updateCategory: (id: number, input: FinanceCategoryInput) => api.put<FinanceCategoryDto>(`${F}/categories/${id}`, input),
  deleteCategory: (id: number) => api.delete<void>(`${F}/categories/${id}`),

  transactions: (filter: FinanceTransactionFilter = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filter)) if (v !== undefined && v !== null && v !== "") qs.set(k, String(v));
    const s = qs.toString();
    return api.get<FinanceTransactionDto[]>(`${F}/transactions${s ? "?" + s : ""}`);
  },
  createTransaction: (input: FinanceTransactionInput) => api.post<FinanceTransactionDto>(`${F}/transactions`, input),
  updateTransaction: (id: number, input: FinanceTransactionInput) => api.put<FinanceTransactionDto>(`${F}/transactions/${id}`, input),
  deleteTransaction: (id: number) => api.delete<void>(`${F}/transactions/${id}`),
  importRows: (accountId: number, rows: FinanceImportRow[]) =>
    api.post<FinanceImportResult>(`${F}/transactions/import`, { accountId, rows }),

  budgets: (month?: string) => api.get<FinanceBudgetDto[]>(`${F}/budgets${month ? "?month=" + month : ""}`),
  upsertBudget: (categoryId: number, monthlyLimitCents: number) =>
    api.put<FinanceBudgetDto>(`${F}/budgets`, { categoryId, monthlyLimitCents }),
  resetBudgets: () => api.post<FinanceBudgetDto[]>(`${F}/budgets/reset`, {}),
  undoResetBudgets: () => api.delete<FinanceBudgetDto[]>(`${F}/budgets/reset`),
  deleteBudget: (id: number) => api.delete<void>(`${F}/budgets/${id}`),

  recurrings: () => api.get<FinanceRecurringDto[]>(`${F}/recurrings`),
  createRecurring: (input: FinanceRecurringInput) => api.post<FinanceRecurringDto>(`${F}/recurrings`, input),
  updateRecurring: (id: number, input: FinanceRecurringInput) => api.put<FinanceRecurringDto>(`${F}/recurrings/${id}`, input),
  deleteRecurring: (id: number) => api.delete<void>(`${F}/recurrings/${id}`),

  /** Lo que te deben de gastos compartidos (pendiente; con `all` también lo cobrado), o el de un movimiento. */
  shares: (opts: { all?: boolean; transactionId?: number } = {}) => {
    const qs = new URLSearchParams();
    if (opts.all) qs.set("all", "true");
    if (opts.transactionId) qs.set("transactionId", String(opts.transactionId));
    const s = qs.toString();
    return api.get<FinanceShareItemDto[]>(`${F}/shares${s ? "?" + s : ""}`);
  },
  sharePaid: (id: number) => api.post<FinanceShareItemDto>(`${F}/shares/${id}/paid`),
  shareUnpaid: (id: number) => api.delete<FinanceShareItemDto>(`${F}/shares/${id}/paid`),

  debts: () => api.get<FinanceDebtDto[]>(`${F}/debts`),
  createDebt: (input: FinanceDebtInput) => api.post<FinanceDebtDto>(`${F}/debts`, input),
  updateDebt: (id: number, input: FinanceDebtInput) => api.put<FinanceDebtDto>(`${F}/debts/${id}`, input),
  deleteDebt: (id: number) => api.delete<void>(`${F}/debts/${id}`),

  holdings: () => api.get<FinanceHoldingDto[]>(`${F}/holdings`),
  createHolding: (input: FinanceHoldingInput) => api.post<FinanceHoldingDto>(`${F}/holdings`, input),
  updateHolding: (id: number, input: FinanceHoldingInput) => api.put<FinanceHoldingDto>(`${F}/holdings/${id}`, input),
  deleteHolding: (id: number) => api.delete<void>(`${F}/holdings/${id}`),
};

export const activitiesApi = {
  list: (from?: string, to?: string) => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString();
    return api.get<TrainingActivityDto[]>(`/api/activities${qs ? `?${qs}` : ""}`);
  },
  names: () => api.get<{ name: string; category: ActivityCategory }[]>("/api/activities/names"),
  create: (dto: TrainingActivityInput) => api.post<TrainingActivityDto>("/api/activities", dto),
  update: (id: number, dto: TrainingActivityInput) => api.put<TrainingActivityDto>(`/api/activities/${id}`, dto),
  remove: (id: number) => api.delete<void>(`/api/activities/${id}`),
  steps: (days = 7) => api.get<StepsOverviewDto>(`/api/activities/steps?days=${days}`),
  setSteps: (steps: number, date?: string) => api.put<StepsOverviewDto>("/api/activities/steps", { steps, date }),
};

export const habitsApi = {
  week: (date?: string) => api.get<HabitWeekDto>(`/api/habits/week${date ? `?date=${date}` : ""}`),
  create: (dto: HabitInput) => api.post<{ id: number }>("/api/habits", dto),
  update: (id: number, dto: HabitInput) => api.put<void>(`/api/habits/${id}`, dto),
  remove: (id: number) => api.delete<void>(`/api/habits/${id}`),
  order: (ids: number[]) => api.put<void>("/api/habits/order", ids),
  log: (id: number, date: string, data: { count?: number; note?: string }) =>
    api.put<void>(`/api/habits/${id}/log`, { date, ...data }),
  stats: (id: number) => api.get<HabitStatsDto>(`/api/habits/${id}/stats`),
};

/** Recordatorios de Apple copiados por el atajo del iPhone (solo lectura). */
export const remindersApi = {
  list: () => api.get<AppleRemindersDto>("/api/reminders"),
};

export const goalsApi = {
  get: (period: GoalPeriod, date?: string) => api.get<GoalPeriodDto>(`/api/goals?period=${period}${date ? `&date=${date}` : ""}`),
  create: (dto: GoalInput) => api.post<{ id: number }>("/api/goals", dto),
  update: (id: number, dto: GoalInput) => api.put<void>(`/api/goals/${id}`, dto),
  remove: (id: number) => api.delete<void>(`/api/goals/${id}`),
  setValue: (id: number, date: string, value: number) => api.put<void>(`/api/goals/${id}/value`, { date, value }),
};
