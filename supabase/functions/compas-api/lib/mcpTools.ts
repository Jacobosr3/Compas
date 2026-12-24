// Herramientas del conector MCP (mismas descripciones y esquemas que la API .NET).
const tool = (name: string, description: string, inputSchema: unknown) => ({ name, description, inputSchema });

export const instructions = "Conector de Compás. Antes de programar, lee get_profile (fase volumen/mantenimiento/definición, peso objetivo, "
                                       + "medidas, objetivos de fuerza, huecos semanales de entreno y reglas de progresión por ejercicio) y list_calendar_events "
                                       + "(bloques ocupados) para no pisar nada. list_activities da los entrenamientos que no son de pesas (cardio, "
                                       + "deportes, fuerza sin pesas…): tenlos en cuenta para la fatiga y las cargas. upsert_workout_session programa un entreno con sus pesos objetivo "
                                       + "(idempotente con source + externalId); con startTime también lo coloca en el calendario y en Google Calendar. "
                                       + "Las horas son siempre las locales del usuario (Europe/Madrid). "
                                       + "Comidas: list_pending_meals devuelve las fotos pendientes; estima alimentos, cantidades y calorías y guárdalo con "
                                       + "submit_meal_analysis (solo propone: el usuario confirma en la app). "
                                       + "get_nutrition_summary da los totales confirmados. send_notification manda un aviso al móvil del usuario: úsalo "
                                       + "al terminar una automatización (p. ej. tras analizar comidas o la progresión semanal) con un resumen breve.";

export const tools = [
        tool("upsert_workout_session",
            "Crea o actualiza una sesión de entrenamiento programada con sus ejercicios, series y pesos objetivo. "
            + "Si ya existe una con el mismo source + externalId (o, sin ellos, mismo día y título) la sustituye entera.",
            {
                "type": "object",
                "required": ["title", "date", "exercises"],
                "properties": {
                    "title": { "type": "string", "description": "Nombre de la sesión, p. ej. \"Push\"." },
                    "date": { "type": "string", "description": "Día programado, formato yyyy-MM-dd." },
                    "startTime": { "type": "string", "description": "Hora de inicio HH:mm (hora local). Si se indica, la sesión se coloca en el calendario y en Google Calendar; si se omite, se quita su evento." },
                    "durationMinutes": { "type": "integer", "description": "Duración en minutos (15-300, por defecto 75); solo con startTime." },
                    "notes": { "type": "string" },
                    "source": { "type": "string", "description": "Origen, p. ej. \"hevy\"." },
                    "externalId": { "type": "string", "description": "Id estable en el origen (p. ej. id de rutina + fecha) para no duplicar." },
                    "exercises": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["name", "sets"],
                            "properties": {
                                "name": { "type": "string" },
                                "notes": { "type": "string" },
                                "sets": {
                                    "type": "array",
                                    "items": {
                                        "type": "object",
                                        "required": ["type"],
                                        "properties": {
                                            "type": { "type": "string", "enum": ["warmup", "normal", "dropset", "failure"] },
                                            "weightKg": { "type": "number", "description": "Peso objetivo en kg; omitir si es peso corporal." },
                                            "reps": { "type": "integer", "description": "Repeticiones objetivo." }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }),
        tool("list_workout_sessions", "Lista las sesiones programadas, opcionalmente entre dos fechas (yyyy-MM-dd, ambas incluidas).",
            {
                "type": "object",
                "properties": {
                    "from": { "type": "string" },
                    "to": { "type": "string" }
                }
            }),
        tool("list_calendar_events",
            "Bloques ocupados del calendario (incluye Google Calendar) entre dos días, ambos incluidos, en hora local. Úsalo para elegir huecos libres.",
            {
                "type": "object",
                "required": ["from", "to"],
                "properties": {
                    "from": { "type": "string", "description": "yyyy-MM-dd" },
                    "to": { "type": "string", "description": "yyyy-MM-dd" }
                }
            }),
        tool("delete_workout_session", "Borra una sesión programada por su id (y su evento de calendario).",
            {
                "type": "object",
                "required": ["id"],
                "properties": { "id": { "type": "integer" } }
            }),
        tool("get_profile",
            "Perfil y objetivos del usuario: altura, edad, sexo, nivel de actividad, fase actual (Bulk = volumen, Maintenance = mantenimiento, "
            + "Cut = definición), peso objetivo y fecha, últimas medidas corporales (la más reciente primero) y objetivos de fuerza.",
            {
                "type": "object",
                "properties": {
                    "measurements": { "type": "integer", "description": "Cuántas medidas recientes devolver (por defecto 30)." }
                }
            }),
        tool("update_profile", "Actualiza el perfil. Solo se cambian los campos que se envían.",
            {
                "type": "object",
                "properties": {
                    "heightCm": { "type": "number" },
                    "birthDate": { "type": "string", "description": "yyyy-MM-dd" },
                    "sex": { "type": "string", "enum": ["male", "female"] },
                    "activityLevel": { "type": "string", "enum": ["sedentary", "light", "moderate", "active", "very_active"] },
                    "phase": { "type": "string", "enum": ["Bulk", "Maintenance", "Cut"] },
                    "phaseStartDate": { "type": "string", "description": "yyyy-MM-dd; al cambiar de fase, por defecto hoy." },
                    "targetWeightKg": { "type": "number" },
                    "targetDate": { "type": "string", "description": "yyyy-MM-dd" },
                    "notes": { "type": "string" }
                }
            }),
        tool("log_body_measurement", "Registra peso y/o medidas de un día; si ya hay registro de esa fecha, actualiza los campos enviados.",
            {
                "type": "object",
                "required": ["date"],
                "properties": {
                    "date": { "type": "string", "description": "yyyy-MM-dd" },
                    "weightKg": { "type": "number" },
                    "bodyFatPct": { "type": "number" },
                    "waistCm": { "type": "number" },
                    "chestCm": { "type": "number" },
                    "hipCm": { "type": "number" },
                    "armCm": { "type": "number" },
                    "thighCm": { "type": "number" },
                    "notes": { "type": "string" }
                }
            }),
        tool("upsert_lift_goal", "Crea o actualiza el objetivo de fuerza de un ejercicio (clave: nombre del ejercicio, sin distinguir mayúsculas).",
            {
                "type": "object",
                "required": ["exerciseName", "targetWeightKg"],
                "properties": {
                    "exerciseName": { "type": "string", "description": "Nombre del ejercicio como en Hevy." },
                    "targetWeightKg": { "type": "number" },
                    "targetReps": { "type": "integer", "description": "Por defecto 1." },
                    "hevyExerciseTemplateId": { "type": "string" },
                    "targetDate": { "type": "string", "description": "yyyy-MM-dd; cadena vacía para quitarla." },
                    "notes": { "type": "string" },
                    "achieved": { "type": "boolean" }
                }
            }),
        tool("delete_lift_goal", "Borra un objetivo de fuerza por su id.",
            {
                "type": "object",
                "required": ["id"],
                "properties": { "id": { "type": "integer" } }
            }),
        tool("set_training_slots",
            "Define los huecos semanales en los que el usuario puede entrenar. SUSTITUYE todos los anteriores (lista vacía = ninguno). "
            + "Cada hueco: día 1 (lunes) a 7 (domingo), hora de inicio HH:mm, minutos disponibles y, opcionalmente, el tipo de sesión preferido.",
            {
                "type": "object",
                "required": ["slots"],
                "properties": {
                    "slots": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["dayOfWeek", "startTime"],
                            "properties": {
                                "dayOfWeek": { "type": "integer", "description": "1 = lunes ... 7 = domingo" },
                                "startTime": { "type": "string", "description": "HH:mm" },
                                "durationMinutes": { "type": "integer", "description": "20-240, por defecto 75" },
                                "label": { "type": "string", "description": "Sesión preferida ese día, p. ej. Push" }
                            }
                        }
                    }
                }
            }),
        tool("upsert_exercise_rules",
            "Crea o actualiza reglas de progresión por ejercicio (clave: nombre del ejercicio, sin distinguir mayúsculas). "
            + "Al completar repMax repeticiones en todas las series se sube incrementKg; por debajo de repMin se mantiene o se baja.",
            {
                "type": "object",
                "required": ["rules"],
                "properties": {
                    "rules": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["exerciseName", "repMin", "repMax", "incrementKg"],
                            "properties": {
                                "exerciseName": { "type": "string" },
                                "repMin": { "type": "integer" },
                                "repMax": { "type": "integer" },
                                "incrementKg": { "type": "number" },
                                "notes": { "type": "string" }
                            }
                        }
                    }
                }
            }),
        tool("delete_exercise_rule", "Borra una regla de progresión por su id.",
            {
                "type": "object",
                "required": ["id"],
                "properties": { "id": { "type": "integer" } }
            }),
        tool("list_pending_meals",
            "Comidas que el usuario ha registrado, con foto, solo con una descripción en la nota, o con ambas, y esperan análisis (las más antiguas primero). "
            + "Devuelve un bloque de texto con los datos (id, fecha, hora, tipo, nota del usuario) y, justo después, las fotos en el orden de photoOrder; "
            + "las comidas con photoOrder nulo no tienen foto: estímalas solo a partir de la nota. Analiza cada una y guarda la estimación "
            + "(calorías, proteínas, hidratos y grasas) con submit_meal_analysis.",
            {
                "type": "object",
                "properties": {
                    "limit": { "type": "integer", "description": "Máximo de comidas (1-10, por defecto 5)." }
                }
            }),
        tool("submit_meal_analysis",
            "Guarda tu estimación de una comida pendiente: lista de alimentos con cantidad y calorías (y macros si puedes). Las calorías y macros "
            + "totales se calculan sumando los alimentos. La comida queda como propuesta: la confirma siempre el usuario en la app, y solo las "
            + "confirmadas cuentan en los totales. No se puede modificar una comida ya confirmada.",
            {
                "type": "object",
                "required": ["id", "items"],
                "properties": {
                    "id": { "type": "integer", "description": "Id de la comida (de list_pending_meals)." },
                    "mealType": { "type": "string", "enum": ["breakfast", "lunch", "snack", "dinner", "other"], "description": "Solo si deduces el tipo de comida; si no, omítelo." },
                    "notes": { "type": "string", "description": "Supuestos e incertidumbre de la estimación (raciones, aceites, salsas…)." },
                    "items": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["name", "calories"],
                            "properties": {
                                "name": { "type": "string", "description": "Alimento, en español." },
                                "quantity": { "type": "string", "description": "Cantidad estimada, p. ej. \"150 g\" o \"2 unidades\"." },
                                "calories": { "type": "number", "description": "kcal de esa cantidad." },
                                "proteinG": { "type": "number" },
                                "carbsG": { "type": "number" },
                                "fatG": { "type": "number" }
                            }
                        }
                    }
                }
            }),
        tool("send_notification",
            "Envía una notificación push a los dispositivos del usuario (la app de Compás instalada en el móvil o el navegador). "
            + "Úsala al terminar una automatización para avisar de lo hecho, p. ej. \"Comidas registradas\" tras analizar comidas. "
            + "Breve y en español; sin datos sensibles.",
            {
                "type": "object",
                "required": ["title", "body"],
                "properties": {
                    "title": { "type": "string", "description": "Título corto (máx. 80 caracteres), p. ej. \"📅 Semana organizada\"." },
                    "body": { "type": "string", "description": "Texto del aviso (máx. 300 caracteres)." },
                    "url": {
                        "type": "string",
                        "enum": ["/", "/agenda", "/proyectos", "/bandeja", "/comidas", "/entrenamientos", "/perfil"],
                        "description": "Pantalla de Compás que se abre al tocar el aviso (por defecto, Hoy: \"/\")."
                    }
                }
            }),
        tool("list_activities",
            "Entrenamientos que NO son de pesas registrados por el usuario en Compás (los de pesas están en Hevy): cardio, deportes de equipo "
            + "o raqueta, fuerza sin pesas (calistenia, escalada…), combate, montaña/aire libre y movilidad. Cada uno con fecha, nombre, category "
            + "(cardio, team, racket, bodyweight, combat, outdoor, mobility, other), durationMinutes, intensity (light, moderate, vigorous), "
            + "bodyFocus (legs, upper, full, core o null), distanceKm y calories (kcal netas por encima del reposo; caloriesManual = true si las "
            + "puso el usuario). Sus kcal ya se suman al objetivo calórico de ese día. Úsalo para ajustar la progresión de cargas según la "
            + "fatiga de la semana. Por defecto, los últimos 7 días.",
            {
                "type": "object",
                "properties": {
                    "from": { "type": "string", "description": "yyyy-MM-dd" },
                    "to": { "type": "string", "description": "yyyy-MM-dd" }
                }
            }),
        tool("get_nutrition_summary",
            "Calorías y macros de las comidas CONFIRMADAS por día entre dos fechas, la media diaria, cuántas comidas esperan análisis o confirmación, "
            + "el mantenimiento y objetivo calórico estimados (Mifflin-St Jeor con el perfil, el último peso y la fase: volumen +300 kcal, "
            + "definición −500 kcal) y los gramos objetivo de proteínas, hidratos y grasas (proteína 1,8 g/kg o 2,2 en definición, grasa 0,9 g/kg "
            + "o 0,8 en definición, el resto en hidratos; si macroSource es \"manual\", el usuario los fijó a mano y los automáticos van en "
            + "autoProteinTargetG/autoCarbsTargetG/autoFatTargetG). Los otros entrenamientos (list_activities) suman sus kcal al objetivo "
            + "de su día: cada día trae activityCalories y targetCalories, targets es el objetivo de hoy y averageTargetCalories la media de "
            + "los objetivos de los días con comidas (compara con ella averageCalories). Por defecto, los últimos 7 días.",
            {
                "type": "object",
                "properties": {
                    "from": { "type": "string", "description": "yyyy-MM-dd" },
                    "to": { "type": "string", "description": "yyyy-MM-dd" }
                }
            })
];
