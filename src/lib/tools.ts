import { prisma } from "@/lib/db";
import { ILLUSTRATED_BY_KIT, EXERCISE_ART } from "@/lib/exercise-art";

/**
 * The yoga poses among the illustrated exercises, as `art` slugs. A yoga
 * flow (create_workout kind "yoga", the generate route) is steered onto
 * these rather than the whole S&C list so the picture matches the pose.
 */
export const YOGA_POSE_SLUGS = [
  "mountain-pose", "chair-pose", "tree-pose", "standing-forward-fold", "wide-leg-forward-fold",
  "downward-dog", "upward-dog", "cobra-pose", "sphinx-pose", "locust-pose", "camel-pose",
  "cat-pose", "cow-pose", "thread-the-needle", "puppy-pose", "childs-pose",
  "low-lunge", "high-lunge", "warrior-one", "warrior-two", "reverse-warrior", "triangle-pose", "extended-side-angle",
  "lizard-pose", "half-split", "kneeling-hip-flexor-stretch", "pigeon-pose", "frog-pose", "garland-pose",
  "seated-forward-fold", "butterfly-pose", "seated-twist", "boat-pose",
  "reclined-figure-four", "happy-baby", "supine-twist", "legs-up-the-wall", "savasana",
  "band-inversion", "band-eversion", "band-dorsiflexion", "band-plantarflexion",
] as const;
const POSE_LABEL_BY_SLUG = new Map(EXERCISE_ART.map((e) => [e.slug, e.label]));
/** `slug (Label)` pairs for prompts — the slug is the diagram key, the label the plain English name. */
export const YOGA_POSE_HINTS = YOGA_POSE_SLUGS.filter((slug) => POSE_LABEL_BY_SLUG.has(slug)).map((slug) => `${slug} (${POSE_LABEL_BY_SLUG.get(slug)})`);
import { format } from "date-fns";
import type Anthropic from "@anthropic-ai/sdk";
import {
  applyPlanGeneration,
  applyPlanModifications,
  weekNumberForDate as weekNumberForPlanDate,
} from "@/lib/apply-plan";
import { normalizeUpdates } from "@/lib/apply-plan";
import {
  WORKOUT_TYPES,
  ACTIVITY_KINDS,
  isWorkoutType,
  isActivityKind,
  parseIsoDay,
  isUuid,
  fieldsFromValues,
  describeFailures,
  adjustWindowError,
  type PlanChange,
} from "@/lib/plan-changes";
import {
  activityTypeCondition,
  parseRangeStart,
  parseRangeEndInclusive,
  clampLimit,
  summarizeWeeks,
  QUERY_LIMIT_MAX,
} from "@/lib/query-normalize";
import { RUN_TYPES, MANUAL_TYPE_FOR_KIND } from "@/lib/activity-types";
import { cleanUntrusted, isValidTimeZone, UNTRUSTED_TOOL_NOTE } from "@/lib/prompt-text";
import { normalizeEquipment } from "@/lib/equipment";
import { serverTranslator, userLang, type ServerT } from "@/lib/i18n-server";
import { fmtDate, fmtNumber, type Lang } from "@/lib/i18n";
import { syncWorkoutsInBackground } from "@/lib/intervals-icu";
import {
  reconcileWeek,
  currentWeekStart,
  weekStartOf,
  resolveCredit,
} from "@/lib/weekly-goals";

// --- Tool definitions for the Anthropic API ---

// Structured interval steps for on-watch guidance (synced to the user's
// watch via intervals.icu). One nesting level: steps, or a repeat block.
const STEPS_SCHEMA = {
  type: "array" as const,
  description:
    "Structured steps for interval/tempo/race_pace workouts so the watch can guide each rep (warmup / Nx(work, recovery) / cooldown). Each step: {kind: warmup|steady|work|recovery|cooldown, distance_km OR duration_min, pace (e.g. '4:25-4:35/km'), label?}. Repeats: {kind: 'repeat', times, steps: [work, recovery]}. Omit for plain easy/long runs — their distance+pace targets are enough.",
  items: {
    type: "object" as const,
    properties: {
      kind: { type: "string", enum: ["warmup", "steady", "work", "recovery", "cooldown", "repeat"] },
      distance_km: { type: "number" },
      duration_min: { type: "number" },
      pace: { type: "string", description: "e.g. '4:25-4:35/km' or '6:30/km'" },
      label: { type: "string", description: "Short cue, e.g. 'stride' or '800m rep'" },
      times: { type: "integer", description: "For kind=repeat" },
      steps: {
        type: "array",
        description: "For kind=repeat — the steps to repeat",
        items: {
          type: "object",
          properties: {
            kind: { type: "string", enum: ["work", "recovery", "steady"] },
            distance_km: { type: "number" },
            duration_min: { type: "number" },
            pace: { type: "string" },
            label: { type: "string" },
          },
          required: ["kind"],
        },
      },
    },
    required: ["kind"],
  },
};

export const toolDefinitions: Anthropic.Tool[] = [
  {
    name: "log_health",
    description:
      "Log a health note, injury, or observation mentioned by the user.",
    input_schema: {
      type: "object" as const,
      properties: {
        entry_type: {
          type: "string",
          enum: ["injury", "note", "race_result", "weight"],
        },
        description: { type: "string" },
        body_part: { type: "string" },
        severity: { type: "string", enum: ["minor", "moderate", "severe"] },
        value: {
          type: "number",
          description: "For weight (kg) or race time (seconds)",
        },
      },
      required: ["entry_type", "description"],
    },
  },
  {
    name: "resolve_health_note",
    description:
      "Mark an active health note as resolved — an injury or niggle that has healed, or a note that no longer applies. Resolved notes leave your context. Use the id shown after the note in ACTIVE HEALTH NOTES.",
    input_schema: {
      type: "object" as const,
      properties: {
        id: { type: "string", description: "The note's id as shown in ACTIVE HEALTH NOTES (the first 8 characters are enough)." },
      },
      required: ["id"],
    },
  },
  {
    name: "log_activity",
    description:
      "Log a manual activity the user DID (past or today — never a future session) but didn't record on Strava. Logging the same activity again within a few minutes is ignored, so a retry never double-counts.",
    input_schema: {
      type: "object" as const,
      properties: {
        date: {
          type: "string",
          description: "The athlete's LOCAL date 'yyyy-MM-dd' (or 'yyyy-MM-ddTHH:mm' if they said when). Defaults to now in their timezone.",
        },
        activity_type: {
          type: "string",
          enum: ["run", "cycle", "swim", "strength", "yoga", "hike", "climb", "other"],
        },
        distance_km: { type: "number" },
        duration_min: { type: "number" },
        description: { type: "string" },
        avg_pace: {
          type: "string",
          description: "Optional, e.g., '5:30/km'",
        },
        perceived_effort: {
          type: "integer",
          description: "1-10 scale",
        },
      },
      required: ["activity_type", "duration_min", "description"],
    },
  },
  {
    name: "query_data",
    description:
      "Retrieve specific historical training data not in the default context window. Recorded-activity queries (activities, weekly_summary, pace_trend, heart_rate_trend, workout_comparison) default to the last 90 days and return at most `limit` rows — the most recent ones (default 20, max 100); 'weekly_summary' returns per-week totals broken down BY SPORT (by_sport.run.km, by_sport.cycle.km, …) — run_km is running only, never add sports together. query_type 'plan_outline' returns the ACTIVE plan's full structure — goal, race date, every phase, and every week's start date, detail level, target km, target sessions and session codes — use it before converting or restructuring an existing plan. query_type 'workout_details' returns the FULL content of planned sessions in a date range (default: today to +14 days): description, structured steps, targets, status, and for strength and yoga sessions the exact exercise/pose list of the linked guided timer session — use it whenever the athlete asks what a session involves or you need to check before changing one. Yoga sessions return their pose flow the same way (guided_session.kind \"yoga\").",
    input_schema: {
      type: "object" as const,
      properties: {
        query_type: {
          type: "string",
          enum: [
            "activities",
            "weekly_summary",
            "pace_trend",
            "heart_rate_trend",
            "workout_comparison",
            "plan_outline",
            "workout_details",
          ],
        },
        filters: {
          type: "object",
          properties: {
            activity_type: {
              type: "string",
              description:
                "For activities / heart_rate_trend: a sport family — run, cycle, swim, hike, strength, climb, yoga (\"run\" includes trail, treadmill and virtual runs) — or an exact recorded type such as TrailRun. Case does not matter.",
            },
            workout_type: { type: "string", enum: [...WORKOUT_TYPES], description: "For workout_details: only planned sessions of this type." },
            date_from: { type: "string", description: "'yyyy-MM-dd', the athlete's local date (inclusive)" },
            date_to: { type: "string", description: "'yyyy-MM-dd', the athlete's local date — INCLUSIVE, the whole of that day" },
            limit: { type: "integer", description: "Max rows, 1-100 (default 20)" },
          },
        },
        description: {
          type: "string",
          description: "What you're looking for",
        },
      },
      required: ["query_type", "description"],
    },
  },
  {
    name: "adjust_plan",
    description:
      "Make reactive micro-adjustments to EXISTING workouts in the two-week detail window (this week and next — up to 14 days ahead of today; the tool rejects anything further out). Applied immediately, no user confirmation needed. Use for: changing the distance, pace or duration of a session, MOVING a session to a different day inside the window (pass `date` in updates — you can move it and retarget it in the same adjustment), reducing intensity after fatigue signals, marking a workout as covered. Do NOT use for: adding/deleting workouts, changing workout or sport types, anything more than 14 days out, changing weekly km targets — those are modify_plan.",
    input_schema: {
      type: "object" as const,
      properties: {
        adjustments: {
          type: "array",
          items: {
            type: "object",
            properties: {
              workout_id: { type: "string" },
              action: {
                type: "string",
                enum: ["update_targets", "swap_rest_day", "mark_covered"],
              },
              updates: {
                type: "object",
                description:
                  "Fields to change. Use exactly these names. Not used by mark_covered.",
                properties: {
                  distance: { type: "number", description: "Target distance in KILOMETRES" },
                  pace: { type: "string", description: "Target pace, e.g. '6:15-6:45/km'" },
                  duration: { type: "number", description: "Target duration in MINUTES" },
                  date: {
                    type: "string",
                    description:
                      "ISO date (YYYY-MM-DD) to move this workout to. Works with update_targets — you can move a session and change its targets in ONE adjustment.",
                  },
                  swap_with_workout_id: {
                    type: "string",
                    description: "swap_rest_day only: the workout to trade dates with.",
                  },
                },
              },
              reason: { type: "string" },
            },
          },
        },
        summary: {
          type: "string",
          description: "Human-readable summary for dashboard notification",
        },
      },
      required: ["adjustments", "summary"],
    },
  },
  {
    name: "modify_plan",
    description:
      "Apply structural changes to the training plan. APPLIED IMMEDIATELY when called — the app has no confirmation step and no undo, so the confirmation happens in chat BEFORE the call: for anything destructive or large (deleting or skipping sessions, changing several sessions at once, changing a week's target) describe the change and wait for the athlete's yes; a single small change the athlete has just explicitly asked for (\"add a swim on Thursday\") is already confirmed — call it directly. Use for: adding/deleting/skipping workouts, changing workout or sport types, moving workouts across weeks, any change more than 14 days out, and setting a week's planned volume (action set_week_target: target_km and/or target_sessions for one week, named by week_number or by week_start). Phase boundaries cannot be edited here — restructuring phases means a new generate_plan. ALL-OR-NOTHING: the whole batch is validated first; if any change is invalid NOTHING is written and the error names the change to fix — correct it and resend the whole batch. An `add` identical to a workout already on the plan (same date, type and title) is skipped and reported, so resending a batch never duplicates sessions. ONE WORKOUT = ONE SPORT, ONE SESSION: when adding a brick or double day, add it as separate single-sport workouts on the same date (each its own activity_type/title/targets), never one combined entry — combined workouts don't sync to the watch.",
    input_schema: {
      type: "object" as const,
      properties: {
        changes: {
          type: "array",
          items: {
            type: "object",
            properties: {
              action: {
                type: "string",
                enum: ["update", "skip", "add", "delete", "set_week_target"],
              },
              workout_id: {
                type: "string",
                description: "For update/skip/delete",
              },
              date: {
                type: "string",
                description: "For add ONLY: the new workout's ISO date. To MOVE an existing workout put `date` inside `updates`.",
              },
              week_number: {
                type: "integer",
                description: "For set_week_target: the plan week, as numbered in the plan context / plan_outline.",
              },
              week_start: {
                type: "string",
                description: "For set_week_target, instead of (or as a cross-check with) week_number: an ISO date inside that week.",
              },
              target_km: {
                type: "number",
                description: "For set_week_target: the week's planned RUNNING km (0-400; 0 for a week tracked by sessions).",
              },
              target_sessions: {
                type: "integer",
                description: "For set_week_target: the week's planned number of sessions (0-21).",
              },
              updates: {
                type: "object",
                description:
                  "update: the fields to change — at least one, an update without it is rejected. add: the new workout's fields. Use exactly these names.",
                properties: {
                  title: { type: "string" },
                  // Generated from the Prisma enums (plan-changes.ts), which
                  // the executor validates against too — one source of truth.
                  workout_type: { type: "string", enum: [...WORKOUT_TYPES] },
                  activity_type: { type: "string", enum: [...ACTIVITY_KINDS], description: "REQUIRED for non-running sessions (a yoga/mobility flow is workout_type \"yoga\" + activity_type \"yoga\")" },
                  distance: { type: "number", description: "KILOMETRES" },
                  pace: { type: "string" },
                  duration: { type: "number", description: "MINUTES" },
                  date: { type: "string", description: "update only: ISO date to move the workout to" },
                  description: { type: "string" },
                  steps: STEPS_SCHEMA,
                },
              },
              reason: { type: "string" },
            },
          },
        },
        summary: {
          type: "string",
          description: "Human-readable summary of all changes",
        },
      },
      required: ["changes", "summary"],
    },
  },
  {
    name: "save_profile",
    description:
      "Save structured profile data and coaching notes. Used when users share personal info in chat. Typed fields update user_profiles columns. coaching_notes_update is deep-merged into existing coaching_notes jsonb.",
    input_schema: {
      type: "object" as const,
      properties: {
        name: { type: "string" },
        years_running: { type: "integer" },
        weekly_km_baseline: { type: "number" },
        goal_race: { type: "string" },
        training_equipment: {
          type: "array",
          items: { type: "string" },
          description:
            "Kit the athlete owns, e.g. ['resistance bands', '16kg kettlebell', 'balance board']. REPLACES the stored list, so send the full list, not just the new item — read the current one from EQUIPMENT THE ATHLETE HAS in your context first.",
        },
        goal_race_date: {
          type: "string",
          description: "ISO date",
        },
        goal_time: { type: "string" },
        primary_sport: {
          type: "string",
          description:
            "The athlete's MAIN sport, lowercase singular noun: 'climbing', 'cycling', 'triathlon'. Save it as soon as they make clear their main sport isn't running — it reshapes your persona and their plans. Omit / never set for runners (running is the default).",
        },
        timezone: {
          type: "string",
          description: "IANA timezone name, e.g. 'Europe/Berlin' — not an offset or abbreviation",
        },
        hr_max_bpm: {
          type: "integer",
          description: "Maximum heart rate in bpm (100-230), when the athlete states or has measured it",
        },
        coaching_notes_update: {
          type: "object",
          description:
            "Partial update deep-merged into coaching_notes. Can include: injury_history, preferences, nutrition, race_history, training_history_summary, other. Prefer updating an EXISTING key (send its full new value) over adding a new one, and keep each value to a sentence or two. Set a key to null to delete it once it no longer applies (a follow-up that's done, a date that has passed).",
        },
      },
    },
  },
  {
    name: "generate_plan",
    description:
      "Generate a training plan using the rolling horizon approach. Creates phases for the full plan, plan_weeks metadata for every week, and individual workouts ONLY for weeks with detail_level 'detailed' (weeks 1-2) and 'outline' (weeks 3-4). Do NOT generate workouts for 'target' weeks (week 5+). This dramatically reduces output size. WEEKS ARE MONDAY–SUNDAY: every plan_week start_date is a Monday. If the plan starts mid-week, add a partial lead-in week_number 0 (start_date = the actual start day, running to that Sunday) and begin week_number 1 the following Monday; if it starts on a Monday, begin at week 1 with no week 0.",
    input_schema: {
      type: "object" as const,
      properties: {
        plan_name: {
          type: "string",
          description: "e.g., 'Valencia Marathon 2026'",
        },
        goal: {
          type: "string",
          description: "e.g., 'Sub 3:00'",
        },
        race_date: {
          type: "string",
          description: "ISO date of the race (or end date for general plans)",
        },
        start_date: {
          type: "string",
          description: "ISO date, plan start (should be a Monday)",
        },
        phases: {
          type: "array",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "e.g., 'Base Building'" },
              description: { type: "string" },
              start_week: { type: "integer" },
              end_week: { type: "integer" },
            },
            required: ["name", "start_week", "end_week"],
          },
        },
        plan_weeks: {
          type: "array",
          description: "Metadata for EVERY week of the plan. Required for all weeks.",
          items: {
            type: "object",
            properties: {
              week_number: { type: "integer" },
              start_date: { type: "string", description: "ISO date, Monday of this week" },
              detail_level: {
                type: "string",
                enum: ["detailed", "outline", "target"],
                description: "Weeks 1-2: detailed, weeks 3-4: outline, week 5+: target",
              },
              target_km: { type: "number", description: "Target running km for the week. For non-distance sports (e.g. a climbing plan) set 0 — the app then tracks the week by sessions instead of km." },
              target_sessions: { type: "integer", description: "Number of sessions planned" },
              session_types: {
                type: "array",
                items: { type: "string" },
                description: "Session type codes, one per day Mon-Sun, e.g. ['E','E','I','E','T','L','R']: E easy, I intervals, T tempo, L long, V recovery, P race pace, S strength, Y yoga/mobility flow, X cross-training, R rest (climbing plans: B boulder, C routes)",
              },
            },
            required: ["week_number", "start_date", "detail_level", "target_km", "target_sessions"],
          },
        },
        workouts: {
          type: "array",
          description: "Individual workouts ONLY for 'detailed' weeks (1-2, full specs) and 'outline' weeks (3-4, type + approximate distance only). Do NOT include workouts for 'target' weeks. ONE WORKOUT = ONE SPORT, ONE SESSION: never combine sports or sessions in a single entry. A brick or double day (e.g. run + ride, or AM/PM sessions) is TWO entries on the same date, each with its own activity_type, title, and targets — this is required for the workout to sync to the user's watch.",
          items: {
            type: "object",
            properties: {
              date: { type: "string", description: "ISO date" },
              week_number: { type: "integer" },
              title: { type: "string", description: "e.g., 'Easy Run'" },
              workout_type: {
                type: "string",
                enum: ["easy", "long", "tempo", "interval", "race_pace", "recovery", "rest", "cross_training", "strength", "yoga", "race", "climbing"],
              },
              detail_level: {
                type: "string",
                enum: ["detailed", "outline"],
                description: "detailed = full specs (pace, description). outline = type + approx distance only.",
              },
              activity_type: {
                type: "string",
                enum: ["run", "cycle", "swim", "hike", "strength", "yoga", "climb", "rest", "other"],
                description: "The single sport for this workout (defaults to 'run'). Each workout is exactly one sport — split combined sessions into separate workouts.",
              },
              target_distance_km: { type: "number", description: "REQUIRED for every run (activity_type 'run'), including plain easy runs — km is how running volume is measured. Omit for cycling (use target_duration_min instead)." },
              target_pace: { type: "string", description: "For detailed workouts only, e.g., '4:15-4:30/km'" },
              target_duration_min: { type: "integer", description: "REQUIRED for cycling and other non-run sports (measured in minutes, no km). Optional extra for runs." },
              description: { type: "string", description: "For detailed workouts only" },
              steps: STEPS_SCHEMA,
            },
            required: ["date", "week_number", "title", "workout_type"],
          },
        },
        summary: {
          type: "string",
          description: "Human-readable summary of the plan",
        },
      },
      required: ["plan_name", "goal", "start_date", "phases", "plan_weeks", "workouts", "summary"],
    },
  },
  {
    name: "manage_weekly_goals",
    description:
      "Flexible weekly training goals — 'do this N times this week' with no fixed days. Use for strength, mobility, rehab and any work where WHEN it happens doesn't matter, only HOW OFTEN. Progress is counted automatically from the athlete's activities (Strava, manual logs, in-app workouts), so never ask them to tick anything off. Goals belong to the athlete, not to a training plan, and reset each week. Use action 'set' to create or update one, 'list' to read current progress before commenting on it, 'remove' to drop one, and 'resolve' when a session could have counted towards more than one goal and you need to say which (or that it counts for none).",
    input_schema: {
      type: "object" as const,
      properties: {
        action: { type: "string", enum: ["set", "list", "remove", "resolve"] },
        label: {
          type: "string",
          description: "For set/remove: what the athlete calls it, e.g. 'Ankle strength'. Reused as the identity of the goal within a week.",
        },
        category: {
          type: "string",
          enum: ["strength", "mobility", "nutrition", "recovery", "sport", "other"],
          description: "For set. Determines which activities can count: strength counts WeightTraining/Crossfit/Workout, mobility counts Yoga/Pilates/Workout, recovery counts Yoga/Walk/Hike, sport counts sessions of the sport itself (climbing, rides, swims, runs). nutrition and other are tracked but never auto-counted.",
        },
        target_count: { type: "integer", description: "For set: how many sessions this week." },
        week_start: {
          type: "string",
          description: "Optional ISO date (Monday). Defaults to the current week — use that unless the athlete is explicitly planning ahead.",
        },
        activity_id: { type: "string", description: "For resolve: the session in question." },
        goal_id: {
          type: "string",
          description: "For resolve: the goal it should count towards. Omit to count it towards none.",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "add_weekly_tasks",
    description:
      "Add checklist items to a specific week of the training plan — things the athlete ticks off BY HAND: nutrition reminders, recovery protocols, one-off prep (\"book the physio\", \"test race-day breakfast\"). NOT for strength, mobility, yoga or rehab sessions: a session that should happen N times a week is manage_weekly_goals (counted automatically from activities), and a session on a fixed day is a workout in the plan. Only works when an active plan exists; week_number must be a week of that plan. Adding a task that already exists for that week is ignored.",
    input_schema: {
      type: "object" as const,
      properties: {
        tasks: {
          type: "array",
          items: {
            type: "object",
            properties: {
              week_number: { type: "integer", description: "Which week of the plan" },
              description: { type: "string", description: "e.g., '2x lower body strength (squats, lunges, calf raises)'" },
              category: {
                type: "string",
                enum: ["strength", "mobility", "nutrition", "recovery", "sport", "other"],
              },
            },
            required: ["week_number", "description", "category"],
          },
        },
      },
      required: ["tasks"],
    },
  },
  {
    name: "manage_event",
    description:
      "Create, update, or delete calendar events. Use for appointments, meetings, social plans, travel, and birthdays. Birthdays: category 'birthday', all_day true, recurrence yearly, title like \"Anna's birthday\". For training runs, do NOT create events — workouts live in the training plan (use adjust_plan/modify_plan). Times are the user's local time.",
    input_schema: {
      type: "object" as const,
      properties: {
        action: { type: "string", enum: ["create", "update", "delete"] },
        event_id: { type: "string", description: "Required for update/delete" },
        title: { type: "string" },
        start: {
          type: "string",
          description: "Local start: 'yyyy-MM-ddTHH:mm', or 'yyyy-MM-dd' for all-day",
        },
        end: { type: "string", description: "Local end time 'yyyy-MM-ddTHH:mm' (optional)" },
        all_day: { type: "boolean" },
        location: { type: "string" },
        notes: { type: "string" },
        category: {
          type: "string",
          enum: ["work", "family", "training", "social", "health", "birthday", "other"],
        },
        recurrence: {
          type: "object",
          description: "Optional recurrence rule",
          properties: {
            freq: { type: "string", enum: ["none", "daily", "weekly", "monthly", "yearly"] },
            interval: { type: "integer", description: "Every N periods, default 1" },
            until: { type: "string", description: "Last date 'yyyy-MM-dd' (optional)" },
            count: { type: "integer", description: "Total occurrences (optional)" },
          },
        },
        reminder_minutes: { type: "integer", description: "Reminder offset before start" },
        delete_scope: {
          type: "string",
          enum: ["occurrence", "series"],
          description: "For deleting from a recurring event: one occurrence or the whole series. Default series.",
        },
        occurrence_date: {
          type: "string",
          description: "'yyyy-MM-dd' of the occurrence, required when delete_scope=occurrence",
        },
      },
      required: ["action"],
    },
  },
  {
    name: "query_schedule",
    description:
      "Read the unified schedule — calendar events and planned workouts from the training plan — for a date range. Use to answer 'what does my Thursday look like', to find free slots, and ALWAYS before scheduling something new, so you can flag conflicts (e.g. a long run colliding with an early flight).",
    input_schema: {
      type: "object" as const,
      properties: {
        date_from: { type: "string", description: "'yyyy-MM-dd'" },
        date_to: { type: "string", description: "'yyyy-MM-dd' (inclusive)" },
      },
      required: ["date_from", "date_to"],
    },
  },
  {
    name: "create_workout",
    description:
      'Create a guided session the user can play in the workout timer (big countdown, voice cues). Two kinds. kind "sc" (default): a strength & conditioning circuit — use when the user asks for a workout to DO now or to save for later ("make me a 20-minute core workout", "something for my hips, no equipment"). Design for runners: bodyweight, plus whatever kit is listed under EQUIPMENT THE ATHLETE HAS, 10-30 min, left/right sides as separate entries, short form cues in notes. Prefer mode "time" (30-45s work) for flow; "reps" only where counting matters. kind "yoga": a flow of HELD POSES with breath cues (voice + soft chime) — use for yoga, mobility, stretching, wind-down and recovery requests ("a 15-minute hip opener", "something to stretch after my run", "evening yoga"). Yoga rules: every exercise is mode "time" with workSec = the hold (10-300s; typically 30-60s, 60-120s for deep hip/hamstring holds), restSec 0 (poses flow into each other, no rest blocks), no reps; blocks use rounds 1 (rounds 2-3 only for a sequence deliberately repeated, e.g. a sun salutation); left/right poses are two entries; `note` is a short breathing/alignment cue ("exhale, sink the hips", "5 slow breaths, long spine"); `art` is the pose slug — ' +
      YOGA_POSE_SLUGS.join(', ') +
      ' — with a plain pose name ("Downward dog", not Sanskrit); 8-25 min total, open gently and end on the floor (child\'s pose, supine twist or savasana). Respect active injuries from the health context. ILLUSTRATED EXERCISES: these have a diagram the athlete sees mid-workout, so prefer them verbatim whenever one fits what you want — ' +
      ILLUSTRATED_BY_KIT +
      '. Left/right variants keep the name and append " (left)"/" (right)". Use a different exercise only when none of these expresses the movement. LANGUAGE: write title, focus, block labels, exercise names and notes in the athlete\'s PROFILE language — the one named in your LANGUAGE instruction, or English when there is none — even if the athlete typed this message in another language; the "art" key always stays English. After creating, tell the user it\'s ready in the Workouts screen.',
    input_schema: {
      type: "object" as const,
      properties: {
        title: { type: "string", description: "e.g. 'Core Stability 15' or 'Evening hip flow'" },
        kind: {
          type: "string",
          enum: ["sc", "yoga"],
          description: "Session kind: \"sc\" (default) = strength & conditioning circuit with timer + optional rest; \"yoga\" = flow of held poses with breath cues (time-only holds 10-300s, restSec 0, no reps, rounds 1-3).",
        },
        focus: { type: "string", description: "e.g. 'core', 'hips & glutes', 'full body', 'hips & hamstrings', 'shoulders & thoracic'" },
        definition: {
          type: "object",
          description:
            "The workout structure. Shape: {warmupSec?, cooldownSec?, blocks: [{label?, rounds (1-10), restBetweenRoundsSec?, exercises: [{name, mode: 'time'|'reps', workSec? (5-600, for time), reps? (1-100, for reps), restSec? (0-600), note?}]}]} — 1-3 blocks, 3-8 exercises each. For kind \"yoga\": mode 'time' only, workSec 10-300 (the hold), restSec 0, rounds 1-3, note = breath cue, art = pose slug.",
          properties: {
            warmupSec: { type: "integer" },
            cooldownSec: { type: "integer" },
            blocks: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  label: { type: "string" },
                  rounds: { type: "integer" },
                  restBetweenRoundsSec: { type: "integer" },
                  exercises: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        name: { type: "string" },
                        art: {
                          type: "string",
                          description:
                            "Diagram key for this exercise — the ILLUSTRATED EXERCISES name in lowercase with hyphens (\"Side plank\" -> \"side-plank\", \"Calf raises (bent knee)\" -> \"calf-raises-bent-knee\"). ALWAYS set it when an illustrated exercise fits, especially when you write the name in another language: the picture is chosen by this key, not by the name. Omit only for an exercise with no diagram.",
                        },
                        mode: { type: "string", enum: ["time", "reps"] },
                        workSec: { type: "integer" },
                        reps: { type: "integer" },
                        restSec: { type: "integer" },
                        note: { type: "string" },
                      },
                      required: ["name", "mode"],
                    },
                  },
                },
                required: ["rounds", "exercises"],
              },
            },
          },
          required: ["blocks"],
        },
      },
      required: ["title", "definition"],
    },
  },
  {
    name: "manage_recipe",
    description:
      "The user's recipe library (kitchen helper). Actions: 'search' recipes by ingredient/title/tag (ALWAYS search before suggesting meals — prefer their own saved recipes), 'get' full ingredients+steps by id, 'save' a new recipe (when the user asks to keep one you suggested, or dictates one), 'cooked' to log that they made it, 'delete'. Pantry staples (ingredients always in stock, e.g. curry paste, chickpeas — assume them available in EVERY suggestion): 'staples_add' / 'staples_remove' with the staples array, 'staples_list' to read. When the user lists ingredients they have (\"I have zucchini, eggs, feta\"), search the library for matches first, then suggest — combining their listed ingredients WITH their pantry staples — and consider their training: carb-forward before long runs, protein after strength sessions.",
    input_schema: {
      type: "object" as const,
      properties: {
        action: { type: "string", enum: ["search", "get", "save", "cooked", "delete", "staples_add", "staples_remove", "staples_list"] },
        recipe_id: { type: "string", description: "For get/cooked/delete" },
        query: { type: "string", description: "For search — ingredient, title, or tag" },
        staples: { type: "array", items: { type: "string" }, description: "For staples_add/staples_remove — ingredient names" },
        title: { type: "string" },
        ingredients: { type: "array", items: { type: "string" }, description: "One entry per ingredient, with quantity" },
        steps: { type: "array", items: { type: "string" } },
        tags: { type: "array", items: { type: "string" } },
        servings: { type: "integer" },
        time_min: { type: "integer" },
        notes: { type: "string" },
      },
      required: ["action"],
    },
  },
];

// --- Feature-gated tool selection ---

import type { Features } from "@/lib/features";

const TOOL_FEATURE_GATES: Record<string, (f: Features) => boolean> = {
  manage_event: (f) => f.calendar,
  query_schedule: (f) => f.calendar,
  manage_recipe: (f) => f.kitchen,
};

/**
 * The tool set Brocco gets for a request, respecting the user's feature
 * toggles — with everything disabled this is exactly the classic coaching
 * tool set, so Brocco can't create events/tasks/notes the user opted out of.
 */
export function toolsForFeatures(features: Features): Anthropic.Tool[] {
  return toolDefinitions.filter((t) => {
    const gate = TOOL_FEATURE_GATES[t.name];
    return gate ? gate(features) : true;
  });
}

/**
 * The kitchen chat's tools: the recipe library, plus save_profile so a
 * durable food fact said over the stove (an allergy, "we're vegetarian now")
 * is not lost. Sending all fourteen coaching tools with every cooking
 * question cost several thousand tokens a message for nothing.
 */
const KITCHEN_TOOL_NAMES = ["manage_recipe", "save_profile"];

export function toolsForKitchen(features: Features): Anthropic.Tool[] {
  return toolsForFeatures(features).filter((t) => KITCHEN_TOOL_NAMES.includes(t.name));
}

// --- Tool handlers ---

interface ToolResult {
  success: boolean;
  data?: Record<string, unknown>;
  error?: string;
  // Sent to client as a notification
  notification?: {
    type: string;
    message: string;
    data?: Record<string, unknown>;
  };
}

/**
 * Notifications are app chrome (chips in the chat), so they follow the
 * profile language like the buttons do. Tool `data` and `error` go to the
 * model and stay English. The lang rides along for number/date formatting.
 */
async function notifyT(userId: string): Promise<{ t: ServerT; lang: Lang }> {
  const lang = await userLang(userId);
  return { t: serverTranslator(lang), lang };
}

export async function handleToolCall(
  toolName: string,
  input: Record<string, unknown>,
  userId: string,
  chatMessageId?: string
): Promise<ToolResult> {
  switch (toolName) {
    case "log_health":
      return handleLogHealth(input, userId);
    case "resolve_health_note":
      return handleResolveHealthNote(input, userId);
    case "log_activity":
      return handleLogActivity(input, userId);
    case "query_data":
      return handleQueryData(input, userId);
    case "adjust_plan":
      return handleAdjustPlan(input, userId);
    case "modify_plan":
      return handleModifyPlan(input, userId, chatMessageId);
    case "save_profile":
      return handleSaveProfile(input, userId);
    case "generate_plan":
      return handleGeneratePlan(input, userId, chatMessageId);
    case "manage_weekly_goals":
      return handleManageWeeklyGoals(input, userId);
    case "add_weekly_tasks":
      return handleAddWeeklyTasks(input, userId);
    case "manage_event":
      return handleManageEvent(input, userId);
    case "query_schedule":
      return handleQuerySchedule(input, userId);
    case "create_workout":
      return handleCreateWorkout(input, userId);
    case "manage_recipe":
      return handleManageRecipe(input, userId);
    default:
      return { success: false, error: `Unknown tool: ${toolName}` };
  }
}

// --- resolve_health_note ---

async function handleResolveHealthNote(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const id = String(input.id || "").trim().toLowerCase();
  if (id.length < 6) return { success: false, error: "Give the note's id as shown in ACTIVE HEALTH NOTES." };
  const matches = await prisma.healthLog.findMany({
    where: { userId, status: "active" },
    select: { id: true, description: true },
  });
  const hit = matches.filter((n) => n.id.startsWith(id));
  if (hit.length !== 1) {
    return { success: false, error: hit.length === 0 ? `No active health note with id ${id}.` : `Id ${id} is ambiguous — give more characters.` };
  }
  await prisma.healthLog.update({ where: { id: hit[0].id }, data: { status: "resolved" } });
  // A notification is what marks a turn as having written something (see
  // groundStatusMarker). Without one, a truthful "[STATUS:done] marked your
  // knee as healed" was downgraded to :info.
  const { t } = await notifyT(userId);
  const short = hit[0].description.replace(/\s+/g, " ").trim();
  return {
    success: true,
    data: { resolved: hit[0].id, description: hit[0].description },
    notification: {
      type: "health_resolved",
      message: t("notify.healthResolved", { detail: short.length > 80 ? short.slice(0, 79) + "…" : short }),
      data: { id: hit[0].id },
    },
  };
}

// --- log_health ---

async function handleLogHealth(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const entry = await prisma.healthLog.create({
    data: {
      userId,
      date: new Date(),
      entryType: input.entry_type as "injury" | "note" | "race_result" | "weight",
      description: input.description as string,
      bodyPart: (input.body_part as string) || null,
      severity: (input.severity as "minor" | "moderate" | "severe") || null,
      value: input.value ? Number(input.value) : null,
      status: "active",
    },
  });

  const { t } = await notifyT(userId);
  const severity = entry.severity ? t(`notify.severity.${entry.severity}`) : "";
  const detail = `${input.body_part ? `${input.body_part} ` : ""}${input.description}${severity ? `, ${severity}` : ""}`;
  const msg = t("notify.logged", { detail });

  return {
    success: true,
    data: { id: entry.id, entryType: entry.entryType, description: entry.description },
    notification: {
      type: "health_logged",
      message: msg,
      data: {
        id: entry.id,
        entryType: entry.entryType,
        description: entry.description,
        bodyPart: entry.bodyPart,
        severity: entry.severity,
      },
    },
  };
}

// --- log_activity ---

async function handleLogActivity(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const activityType = input.activity_type as string;
  const dateStr = typeof input.date === "string" && input.date.trim() ? input.date.trim() : undefined;
  const durationMin = Number(input.duration_min);
  const distanceKm = input.distance_km ? Number(input.distance_km) : null;
  const description = String(input.description ?? "").trim();

  if (!description) return { success: false, error: "log_activity needs a `description`." };
  if (!Number.isFinite(durationMin) || durationMin <= 0 || durationMin > 1440) {
    return { success: false, error: `duration_min must be the session length in minutes (1-1440) — got ${JSON.stringify(input.duration_min)}. Nothing was logged.` };
  }
  if (distanceKm !== null && (!Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 1000)) {
    return { success: false, error: `distance_km must be a number of kilometres — got ${JSON.stringify(input.distance_km)}. Nothing was logged.` };
  }

  // start_date_local is the athlete's WALL clock (the same convention Strava
  // rows use, and what every day/week grouping reads). The default used to be
  // `new Date()` — the UTC instant — stored as if it were local time, so a
  // session logged at 00:30 in Berlin landed on the previous day.
  const tzProfile = await prisma.userProfile.findUnique({ where: { userId }, select: { timezone: true } });
  const nowWall = nowInTimezone(tzProfile?.timezone || "Europe/Berlin"); // yyyy-MM-ddTHH:mm
  const todayStr = nowWall.slice(0, 10);
  let startLocal = parseWall(nowWall);
  let startInstant = new Date();
  if (dateStr) {
    const parsed = parseWallStrict(dateStr);
    if (!parsed) {
      return { success: false, error: `"${dateStr}" is not a date — use 'yyyy-MM-dd' (or 'yyyy-MM-ddTHH:mm'), resolving words like "yesterday" yourself. Nothing was logged.` };
    }
    const day = dateStr.slice(0, 10);
    if (day > todayStr) {
      return { success: false, error: `${day} is in the future (today is ${todayStr}). log_activity records sessions that already happened — a planned session belongs in the plan (modify_plan). Nothing was logged.` };
    }
    // A bare "today" keeps the current time of day; anything else is taken as given.
    if (!(day === todayStr && dateStr.length <= 10)) {
      startLocal = parsed;
      if (day !== todayStr) startInstant = parsed;
    }
  }

  // Parse pace if provided
  let paceSecondsPerKm: number | null = null;
  let avgPacePerKm: string | null = (input.avg_pace as string) || null;
  if (avgPacePerKm) {
    const parts = avgPacePerKm.replace("/km", "").split(":");
    if (parts.length === 2) {
      paceSecondsPerKm = parseInt(parts[0]) * 60 + parseInt(parts[1]);
      if (!Number.isFinite(paceSecondsPerKm)) paceSecondsPerKm = null;
    }
  } else if (distanceKm && distanceKm > 0) {
    paceSecondsPerKm = Math.round((durationMin * 60) / distanceKm);
    const mins = Math.floor(paceSecondsPerKm / 60);
    const secs = paceSecondsPerKm % 60;
    avgPacePerKm = `${mins}:${secs.toString().padStart(2, "0")}/km`;
  }

  // Same mapping a manually confirmed plan session uses (activity-types.ts).
  const storedType = MANUAL_TYPE_FOR_KIND[activityType] || "Workout";

  // A retried tool call (the reply was lost, the model called again) must not
  // count the session twice: the same manual activity — type, name, day,
  // duration, distance — logged in the last ten minutes is the same one.
  const dayStart = parseWall(wallDateString(startLocal));
  const recentTwin = await prisma.activity.findFirst({
    where: {
      userId,
      source: "manual",
      activityType: storedType,
      name: description,
      createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
      startDateLocal: { gte: dayStart, lt: addDaysWall(dayStart, 1) },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, activityType: true, durationMin: true, distanceKm: true },
  });
  if (
    recentTwin &&
    Math.abs(Number(recentTwin.durationMin) - durationMin) < 0.01 &&
    Math.abs((recentTwin.distanceKm ? Number(recentTwin.distanceKm) : 0) - (distanceKm ?? 0)) < 0.01
  ) {
    // No notification: nothing was written by THIS call.
    return {
      success: true,
      data: {
        id: recentTwin.id,
        name: recentTwin.name,
        activityType: recentTwin.activityType,
        duplicate: true,
        note: "This exact activity was already logged a few minutes ago — it is in the log once, not logged again.",
      },
    };
  }

  const activity = await prisma.activity.create({
    data: {
      userId,
      source: "manual",
      name: description,
      activityType: storedType,
      distanceKm: distanceKm,
      durationMin: durationMin,
      avgPacePerKm,
      paceSecondsPerKm,
      perceivedEffort: input.perceived_effort ? Number(input.perceived_effort) : null,
      startDate: startInstant,
      startDateLocal: startLocal,
    },
  });

  const { t, lang } = await notifyT(userId);
  return {
    success: true,
    data: {
      id: activity.id,
      name: activity.name,
      activityType: activity.activityType,
    },
    notification: {
      type: "activity_logged",
      message: distanceKm
        ? t("notify.activityLoggedKm", { description, km: fmtNumber(distanceKm, lang, 2, 0) })
        : t("notify.activityLogged", { description }),
      data: { id: activity.id },
    },
  };
}

// --- query_data ---

async function handleQueryData(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const queryType = input.query_type as string;
  const filters = (input.filters as Record<string, unknown>) || {};

  // Activity timestamps are the athlete's wall clock anchored to UTC, so the
  // range is built the same way: "now" is their local now (a plain new Date()
  // is 1-2 h behind in Berlin and cut off the run they just finished), and
  // date_to is INCLUSIVE — the whole of that day, not its first millisecond.
  const tzProfile = await prisma.userProfile.findUnique({ where: { userId }, select: { timezone: true } });
  const todayStr = todayInTimezone(tzProfile?.timezone || "Europe/Berlin");
  const todayStart = parseWall(todayStr);
  if (filters.date_from != null && filters.date_from !== "" && !parseRangeStart(filters.date_from)) {
    return { success: false, error: `filters.date_from "${String(filters.date_from)}" is not a date — use 'yyyy-MM-dd'.` };
  }
  if (filters.date_to != null && filters.date_to !== "" && !parseRangeEndInclusive(filters.date_to)) {
    return { success: false, error: `filters.date_to "${String(filters.date_to)}" is not a date — use 'yyyy-MM-dd'.` };
  }
  const dateFrom = parseRangeStart(filters.date_from) ?? addDaysWall(todayStart, -90);
  const dateTo = parseRangeEndInclusive(filters.date_to) ?? (parseRangeEndInclusive(todayStr) as Date);
  const limit = clampLimit(filters.limit, 20);
  const typeFilter = activityTypeCondition(filters.activity_type);
  // Trend queries read oldest → newest, but when the range holds more rows
  // than `limit` it is the NEWEST that must survive the cut. (They used to
  // be fetched ascending with `take`, which returned the oldest twenty of
  // ninety days and silently dropped everything recent.)
  const cutNote = (count: number) =>
    count >= limit
      ? { note: `Showing the most recent ${limit} rows in the range — there may be more. Narrow the dates or raise filters.limit (max ${QUERY_LIMIT_MAX}).` }
      : {};

  switch (queryType) {
    case "activities": {
      const activities = await prisma.activity.findMany({
        where: {
          userId,
          startDateLocal: { gte: dateFrom, lte: dateTo },
          ...(typeFilter ? { activityType: typeFilter } : {}),
        },
        orderBy: { startDateLocal: "desc" },
        take: limit,
        select: {
          name: true,
          activityType: true,
          distanceKm: true,
          durationMin: true,
          avgPacePerKm: true,
          avgHeartRate: true,
          elevationGainM: true,
          perceivedEffort: true,
          startDateLocal: true,
          source: true,
        },
      });
      return {
        success: true,
        data: {
          range: { from: wallDateString(dateFrom), to: wallDateString(dateTo) },
          activities: activities.map((a) => ({
            ...a,
            name: cleanUntrusted(a.name, 100),
            distanceKm: a.distanceKm ? Number(a.distanceKm) : null,
            durationMin: Number(a.durationMin),
            elevationGainM: a.elevationGainM ? Number(a.elevationGainM) : null,
            date: wallDateString(new Date(a.startDateLocal)),
          })),
          ...cutNote(activities.length),
        },
      };
    }
    case "workout_details": {
      // Planned dates are date-only, so the day itself is the inclusive bound.
      const from = parseIsoDay(filters.date_from) ?? todayStart;
      const to = parseIsoDay(filters.date_to) ?? addDaysWall(from, 14);
      const wantedType = isWorkoutType(filters.workout_type) ? filters.workout_type : null;
      const rows = await prisma.plannedWorkout.findMany({
        where: {
          plan: { userId, status: "active" },
          date: { gte: from, lte: to },
          ...(wantedType ? { workoutType: wantedType } : {}),
        },
        orderBy: { date: "asc" },
        take: Math.min(limit, 40),
        select: {
          id: true, date: true, title: true, workoutType: true, activityType: true, status: true,
          targetDistanceKm: true, targetPace: true, targetDurationMin: true, description: true, steps: true, weekNumber: true,
        },
      });
      const guided = rows.length
        ? await prisma.guidedWorkout.findMany({
            where: { userId, plannedWorkoutId: { in: rows.map((r) => r.id) } },
            select: { plannedWorkoutId: true, title: true, focus: true, durationMin: true, kind: true, definition: true },
          })
        : [];
      const guidedByWorkout = new Map(guided.map((g) => [g.plannedWorkoutId, g]));
      type Def = { warmupSec?: number; cooldownSec?: number; blocks?: Array<{ label?: string; rounds?: number; exercises?: Array<{ name: string; mode?: string; reps?: number; workSec?: number; restSec?: number; note?: string }> }> };
      return {
        success: true,
        data: {
          range: { from: wallDateString(from), to: wallDateString(to) },
          workouts: rows.map((w) => {
            const g = guidedByWorkout.get(w.id);
            const def = (g?.definition as Def | null) || null;
            return {
              id: w.id,
              date: wallDateString(new Date(w.date)),
              week_number: w.weekNumber,
              title: w.title,
              workout_type: w.workoutType,
              activity_type: w.activityType,
              status: w.status,
              target_distance_km: w.targetDistanceKm != null ? Number(w.targetDistanceKm) : null,
              target_pace: w.targetPace,
              target_duration_min: w.targetDurationMin,
              description: w.description,
              steps: w.steps ?? null,
              guided_session: g
                ? {
                    title: g.title,
                    kind: g.kind,
                    focus: g.focus,
                    duration_min: g.durationMin,
                    blocks: (def?.blocks || []).map((b) => ({
                      label: b.label,
                      rounds: b.rounds,
                      exercises: (b.exercises || []).map((e) => `${e.name}${e.mode === "reps" ? ` ×${e.reps ?? "?"}` : ` ${e.workSec ?? "?"}s`}${e.note ? ` — ${e.note}` : ""}`),
                    })),
                  }
                : null,
            };
          }),
        },
      };
    }
    case "weekly_summary": {
      // Whole weeks: start at the Monday of the week date_from falls in.
      const fromDow = dateFrom.getUTCDay() === 0 ? 7 : dateFrom.getUTCDay();
      const weekStart = addDaysWall(parseWall(wallDateString(dateFrom)), -(fromDow - 1));
      const activities = await prisma.activity.findMany({
        where: {
          userId,
          startDateLocal: { gte: weekStart, lte: dateTo },
        },
        select: {
          activityType: true,
          distanceKm: true,
          durationMin: true,
          startDateLocal: true,
        },
      });

      // Per sport family, never one summed km: adding ride and run
      // kilometres produced a "weekly mileage" no one had run.
      return {
        success: true,
        data: {
          range: { from: wallDateString(weekStart), to: wallDateString(dateTo) },
          weeks: summarizeWeeks(activities),
          note: "Weeks start on Monday. run_km is running only; by_sport lists each sport's own sessions, km and hours — never add km across sports.",
        },
      };
    }
    case "pace_trend": {
      const rows = await prisma.activity.findMany({
        where: {
          userId,
          startDateLocal: { gte: dateFrom, lte: dateTo },
          activityType: { in: RUN_TYPES },
          paceSecondsPerKm: { not: null },
        },
        orderBy: { startDateLocal: "desc" },
        take: limit,
        select: {
          name: true,
          avgPacePerKm: true,
          paceSecondsPerKm: true,
          distanceKm: true,
          startDateLocal: true,
        },
      });
      const runs = rows.reverse();
      return {
        success: true,
        data: {
          runs: runs.map((r) => ({
            date: wallDateString(new Date(r.startDateLocal)),
            name: cleanUntrusted(r.name, 100),
            pace: r.avgPacePerKm,
            paceSeconds: r.paceSecondsPerKm,
            distanceKm: r.distanceKm ? Number(r.distanceKm) : null,
          })),
          ...cutNote(runs.length),
        },
      };
    }
    case "heart_rate_trend": {
      const rows = await prisma.activity.findMany({
        where: {
          userId,
          startDateLocal: { gte: dateFrom, lte: dateTo },
          avgHeartRate: { not: null },
          ...(typeFilter ? { activityType: typeFilter } : {}),
        },
        orderBy: { startDateLocal: "desc" },
        take: limit,
        select: {
          name: true,
          activityType: true,
          avgHeartRate: true,
          maxHeartRate: true,
          avgPacePerKm: true,
          startDateLocal: true,
        },
      });
      const runs = rows.reverse();
      return {
        success: true,
        data: {
          activities: runs.map((r) => ({
            date: wallDateString(new Date(r.startDateLocal)),
            name: cleanUntrusted(r.name, 100),
            type: r.activityType,
            avgHR: r.avgHeartRate,
            maxHR: r.maxHeartRate,
            pace: r.avgPacePerKm,
          })),
          ...cutNote(runs.length),
        },
      };
    }
    case "workout_comparison": {
      // Had no `take` at all — ninety days of runs in one tool result.
      const rows = await prisma.activity.findMany({
        where: {
          userId,
          startDateLocal: { gte: dateFrom, lte: dateTo },
          activityType: { in: RUN_TYPES },
        },
        orderBy: { startDateLocal: "desc" },
        take: limit,
        select: {
          name: true,
          activityType: true,
          distanceKm: true,
          durationMin: true,
          avgPacePerKm: true,
          paceSecondsPerKm: true,
          avgHeartRate: true,
          elevationGainM: true,
          startDateLocal: true,
        },
      });
      const runs = rows.reverse();
      return {
        success: true,
        data: {
          runs: runs.map((r) => ({
            date: wallDateString(new Date(r.startDateLocal)),
            name: cleanUntrusted(r.name, 100),
            distanceKm: r.distanceKm ? Number(r.distanceKm) : null,
            durationMin: Number(r.durationMin),
            pace: r.avgPacePerKm,
            avgHR: r.avgHeartRate,
            elevationM: r.elevationGainM ? Number(r.elevationGainM) : null,
          })),
          ...cutNote(runs.length),
        },
      };
    }
    case "plan_outline": {
      // The chat context only carries this week + next; a plan conversion or
      // restructure needs the WHOLE arc — this returns it compactly.
      const plan = await prisma.plan.findFirst({
        where: { userId, status: "active" },
        include: {
          phases: { orderBy: { orderIndex: "asc" } },
          weeks: { orderBy: { weekNumber: "asc" }, include: { phase: { select: { name: true } } } },
        },
      });
      if (!plan) {
        return { success: false, error: "No active plan." };
      }
      return {
        success: true,
        data: {
          plan_name: plan.name,
          goal: plan.goal,
          race_date: plan.raceDate ? format(new Date(plan.raceDate), "yyyy-MM-dd") : null,
          start_date: format(new Date(plan.startDate), "yyyy-MM-dd"),
          end_date: format(new Date(plan.endDate), "yyyy-MM-dd"),
          phases: plan.phases.map((p) => ({
            name: p.name,
            description: p.description,
            start_week: p.startWeek,
            end_week: p.endWeek,
          })),
          weeks: plan.weeks.map((w) => ({
            week_number: w.weekNumber,
            start_date: format(new Date(w.startDate), "yyyy-MM-dd"),
            detail_level: w.detailLevel,
            target_km: w.targetKm != null ? Number(w.targetKm) : null,
            target_sessions: w.targetSessions,
            session_types: w.sessionTypes,
            phase: w.phase?.name || null,
            notes: w.notes,
          })),
        },
      };
    }
    default:
      return { success: false, error: `Unknown query type: ${queryType}` };
  }
}

const MISSING_ID = (field: string) =>
  `${field} is missing or not a valid id. Nothing was changed. Look the item up first and pass its exact ${field}.`;

// --- adjust_plan ---

async function handleAdjustPlan(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const adjustments = (input.adjustments || []) as Array<{
    workout_id: string;
    action: string;
    updates?: Record<string, unknown>;
    reason: string;
  }>;
  const summary = input.summary as string;

  if (!Array.isArray(adjustments) || adjustments.length === 0) {
    return { success: false, error: "No adjustments provided" };
  }

  const results: Array<{
    workoutId: string;
    action: string;
    success: boolean;
    error?: string;
  }> = [];

  // adjust_plan is the no-confirmation tool, so it is fenced to the two-week
  // detail window the prompt describes (ADJUST_WINDOW_DAYS). The description
  // said "7 days", the prompt "this week + next", and nothing enforced
  // either — a session two months out could be rewritten without a word.
  const tzProfile = await prisma.userProfile.findUnique({ where: { userId }, select: { timezone: true } });
  const todayStr = todayInTimezone(tzProfile?.timezone || "Europe/Berlin");

  for (const adj of adjustments) {
    // A non-uuid id makes Prisma throw on the uuid column rather than match nothing.
    const workout = /^[0-9a-f-]{36}$/i.test(String(adj.workout_id || ""))
      ? await prisma.plannedWorkout.findFirst({
          where: { id: adj.workout_id, plan: { userId, status: "active" } },
        })
      : null;

    if (!workout) {
      results.push({
        workoutId: adj.workout_id,
        action: adj.action,
        success: false,
        error:
          "No workout with that id on the active plan. The workout_id is wrong or stale — re-read the plan context and use an id listed there.",
      });
      continue;
    }

    const outOfWindow =
      adjustWindowError(wallDateString(workout.date), todayStr, "This workout is on") ??
      (typeof adj.updates?.date === "string" || typeof adj.updates?.new_date === "string"
        ? adjustWindowError(String(adj.updates?.date ?? adj.updates?.new_date).slice(0, 10), todayStr, "The new date")
        : null);
    if (outOfWindow) {
      results.push({ workoutId: adj.workout_id, action: adj.action, success: false, error: outOfWindow });
      continue;
    }

    const beforeState = {
      date: wallDateString(workout.date),
      targetDistanceKm: workout.targetDistanceKm ? Number(workout.targetDistanceKm) : null,
      targetPace: workout.targetPace,
      targetDurationMin: workout.targetDurationMin,
      status: workout.status,
    };

    // swap_rest_day moves a workout to another date (optionally trading dates
    // with a second workout). It touches two rows, so it can't go through the
    // single-row updateData path below.
    if (adj.action === "swap_rest_day") {
      const swap = await applyRestDaySwap(userId, workout, adj.updates, todayStr);
      if (!swap.success) {
        results.push({
          workoutId: adj.workout_id,
          action: adj.action,
          success: false,
          error: swap.error,
        });
        continue;
      }
      await prisma.planAdjustmentLog.create({
        data: {
          userId,
          workoutId: adj.workout_id,
          action: "swap_rest_day",
          beforeState,
          afterState: { ...beforeState, date: swap.newDate },
          reason: adj.reason || summary,
          summary,
        },
      });
      // A swap mutates two rows; log the partner's move as well or the audit
      // trail claims only half the change happened.
      if (swap.partnerId) {
        await prisma.planAdjustmentLog.create({
          data: {
            userId,
            workoutId: swap.partnerId,
            action: "swap_rest_day",
            beforeState: { date: swap.newDate },
            afterState: { date: beforeState.date },
            reason: adj.reason || summary,
            summary,
          },
        });
      }
      results.push({ workoutId: adj.workout_id, action: adj.action, success: true });
      continue;
    }

    const updateData: Record<string, unknown> = {};
    if (adj.action === "update_targets" && adj.updates) {
      // Accepts the aliases the model actually emits (distance_km,
      // target_distance_km, target_pace, duration_min…). Anything with no
      // meaning here is rejected rather than dropped, since dropping applies
      // part of the change and reports all of it as done.
      const { values: u, unknown } = normalizeUpdates(adj.updates, [
        "distance",
        "pace",
        "duration",
        "date",
      ]);
      if (unknown.length > 0) {
        results.push({
          workoutId: adj.workout_id,
          action: adj.action,
          success: false,
          error:
            `update_targets does not support ${unknown.map((k) => `\`${k}\``).join(", ")} — it changes distance, pace, duration and date. ` +
            `Nothing was changed. For anything structural (adding, deleting or changing a workout's type) use modify_plan.`,
        });
        continue;
      }

      // Same rules as modify_plan. An unchecked Number("8 km") is NaN, which
      // Prisma refuses by throwing — after earlier adjustments were written.
      const { data: fields, error: fieldError } = fieldsFromValues(u, "update_targets");
      if (fieldError) {
        results.push({ workoutId: adj.workout_id, action: adj.action, success: false, error: `${fieldError} Nothing was changed.` });
        continue;
      }
      Object.assign(updateData, fields);

      // Moving a session within the week is the single most common request
      // ("do Saturday's run today instead"), and the model kept sending `date`
      // here regardless of what the schema said. Handle it rather than reject.
      if (u.date !== undefined) {
        const newDate = parseIsoDay(u.date);
        if (!newDate) {
          results.push({
            workoutId: adj.workout_id,
            action: adj.action,
            success: false,
            error: `"${String(u.date)}" is not a valid ISO date. Nothing was changed.`,
          });
          continue;
        }
        const week = await weekNumberForPlanDate(workout.planId, newDate);
        if (week.kind === "outside") {
          results.push({
            workoutId: adj.workout_id,
            action: adj.action,
            success: false,
            error: `${String(u.date)} falls outside every week of this plan, so the workout would not show up anywhere. Nothing was changed.`,
          });
          continue;
        }
        updateData.date = newDate;
        if (week.kind === "resolved") updateData.weekNumber = week.weekNumber;
      }

      if (Object.keys(updateData).length > 0) updateData.status = "modified";
    } else if (adj.action === "mark_covered") {
      updateData.status = "completed";
    }

    // Nothing to write means nothing changed — never report that as applied.
    if (Object.keys(updateData).length === 0) {
      results.push({
        workoutId: adj.workout_id,
        action: adj.action,
        success: false,
        error:
          adj.action === "update_targets"
            ? "update_targets needs at least one of distance, pace, duration or date in `updates`."
            : `Unsupported action "${adj.action}".`,
      });
      continue;
    }

    await prisma.plannedWorkout.update({
      where: { id: adj.workout_id },
      data: updateData,
    });

    await prisma.planAdjustmentLog.create({
      data: {
        userId,
        workoutId: adj.workout_id,
        action: adj.action as "update_targets" | "swap_rest_day" | "mark_covered",
        beforeState,
        afterState: { ...beforeState, ...updateData },
        reason: adj.reason || summary,
        summary,
      },
    });

    results.push({ workoutId: adj.workout_id, action: adj.action, success: true });
  }

  const failed = results.filter((r) => !r.success);
  const appliedCount = results.length - failed.length;

  // Nothing landed in the database — report a failure so the coach tells the
  // user instead of announcing a change that never happened.
  if (appliedCount === 0) {
    return {
      success: false,
      error: `No adjustments were applied. ${failed
        .map((f) => `${f.action} on ${f.workoutId}: ${f.error}`)
        .join(" | ")}`,
      data: { adjustments: results },
    };
  }

  syncWorkoutsInBackground(userId); // push adjusted targets to the watch calendar

  const { t } = await notifyT(userId);
  return {
    success: true,
    data: { adjustments: results, appliedCount, failedCount: failed.length },
    notification: {
      type: failed.length > 0 ? "plan_adjusted_partial" : "plan_adjusted",
      message:
        failed.length > 0
          ? t("notify.partlyApplied", {
              failed: failed.length,
              total: results.length,
              errors: failed.map((f) => f.error).join(" "),
            })
          : summary,
      data: { results },
    },
  };
}

/**
 * Moves a workout to a different date, optionally trading dates with another
 * workout (the "swap" in swap_rest_day). Both rows are scoped through the
 * plan's userId, and the two dates are written in one transaction so a swap
 * can never leave both workouts on the same day.
 */
async function applyRestDaySwap(
  userId: string,
  workout: { id: string; date: Date; planId: string; weekNumber: number },
  updates: Record<string, unknown> | undefined,
  todayStr: string
): Promise<
  | { success: true; newDate: string; partnerId?: string }
  | { success: false; error: string }
> {
  const partnerId = updates?.swap_with_workout_id as string | undefined;

  if (partnerId) {
    const partner = /^[0-9a-f-]{36}$/i.test(partnerId)
      ? await prisma.plannedWorkout.findFirst({
          where: { id: partnerId, plan: { userId, status: "active" } },
        })
      : null;
    if (!partner) {
      return {
        success: false,
        error: `swap_with_workout_id "${partnerId}" is not a workout on the active plan.`,
      };
    }
    const partnerOutOfWindow = adjustWindowError(wallDateString(partner.date), todayStr, "The workout to swap with is on");
    if (partnerOutOfWindow) return { success: false, error: partnerOutOfWindow };
    // Each row takes the other's weekNumber along with its date — the Plan tab
    // groups strictly by weekNumber, so a swap across a week boundary would
    // otherwise leave a workout displayed under a week it no longer falls in.
    await prisma.$transaction([
      prisma.plannedWorkout.update({
        where: { id: workout.id },
        data: { date: partner.date, weekNumber: partner.weekNumber, status: "modified" },
      }),
      prisma.plannedWorkout.update({
        where: { id: partner.id },
        data: { date: workout.date, weekNumber: workout.weekNumber, status: "modified" },
      }),
    ]);
    return { success: true, newDate: wallDateString(partner.date), partnerId: partner.id };
  }

  const dateStr = updates?.date as string | undefined;
  if (!dateStr) {
    return {
      success: false,
      error: "swap_rest_day needs `updates.date` (the ISO date to move the workout to) or `updates.swap_with_workout_id`.",
    };
  }
  const newDate = parseIsoDay(dateStr);
  if (!newDate) {
    return { success: false, error: `"${dateStr}" is not a valid ISO date.` };
  }

  const week = await weekNumberForPlanDate(workout.planId, newDate);
  if (week.kind === "outside") {
    return {
      success: false,
      error: `${dateStr} falls outside every week of this plan, so the workout would not show up anywhere. Nothing was changed.`,
    };
  }

  await prisma.plannedWorkout.update({
    where: { id: workout.id },
    data: {
      date: newDate,
      status: "modified",
      ...(week.kind === "resolved" ? { weekNumber: week.weekNumber } : {}),
    },
  });
  return { success: true, newDate: wallDateString(newDate) };
}

// --- modify_plan ---

async function handleModifyPlan(
  input: Record<string, unknown>,
  userId: string,
  chatMessageId?: string
): Promise<ToolResult> {
  const changes = (input.changes || []) as PlanChange[];
  const summary = String(input.summary || "Plan changes applied by Brocco");

  if (!Array.isArray(changes) || changes.length === 0) {
    return { success: false, error: "No changes provided" };
  }

  // Applied directly — the confirmation, where one is needed, happened in
  // chat before this call (see the tool description and ADJUSTMENT RULES).
  // All-or-nothing: the batch is validated as a whole and written in one
  // transaction, so a failure never leaves half a restructure behind.
  const outcome = await applyPlanModifications(userId, changes);
  const { results } = outcome;

  if (!outcome.applied) {
    const failedCount = results.filter((r) => !r.success).length;
    return {
      success: false,
      error:
        `NOTHING was changed — modify_plan is all-or-nothing and ${failedCount} of ${results.length} change(s) could not be applied: ` +
        `${describeFailures(results)}. Fix ${failedCount === 1 ? "that change" : "those changes"} and send the whole batch again.`,
      data: { modifications: results },
    };
  }

  const skipped = results.filter((r) => r.skipped);
  // Every change was already in place (a retried batch). True, but nothing
  // was written by this call — so no notification, which is what licenses a
  // "done" status.
  if (outcome.written === 0) {
    return {
      success: true,
      data: {
        modifications: results,
        appliedCount: 0,
        note: "Nothing new was written: every change in this batch is already in place on the plan (see the notes). Do not send it again.",
      },
    };
  }

  syncWorkoutsInBackground(userId); // reflect structural changes on the watch calendar

  const { t } = await notifyT(userId);
  return {
    success: true,
    data: {
      modifications: results,
      summary,
      appliedCount: outcome.written,
      alreadyInPlaceCount: skipped.length,
      failedCount: 0,
    },
    notification: {
      type: "plan_modified",
      message: input.summary ? summary : t("notify.planChangesApplied"),
    },
  };
}

// --- generate_plan ---

async function handleGeneratePlan(
  input: Record<string, unknown>,
  userId: string,
  chatMessageId?: string
): Promise<ToolResult> {
  const planName = input.plan_name as string;
  const goal = input.goal as string;
  const raceDate = input.race_date as string;
  const startDate = input.start_date as string;
  const phases = (input.phases || []) as Array<{
    name: string;
    description?: string;
    start_week: number;
    end_week: number;
  }>;
  const planWeeks = (input.plan_weeks || []) as Array<{
    week_number: number;
    start_date: string;
    detail_level: string;
    target_km: number;
    target_sessions: number;
    session_types?: string[];
  }>;
  const workouts = (input.workouts || []) as Array<{
    date: string;
    week_number: number;
    title: string;
    workout_type: string;
    detail_level?: string;
    activity_type?: string;
    target_distance_km?: number;
    target_pace?: string;
    target_duration_min?: number;
    description?: string;
    steps?: unknown;
  }>;
  const summary = String(input.summary || `New plan: ${planName || "Training plan"}`);

  if (!Array.isArray(workouts) || workouts.length === 0) {
    return {
      success: false,
      error: "The workouts array is empty. Include workouts for detailed weeks (1-2) and outline weeks (3-4). Do NOT include workouts for target weeks (5+).",
    };
  }

  if (!Array.isArray(phases) || phases.length === 0) {
    return {
      success: false,
      error: "The phases array is empty. You must include at least one phase.",
    };
  }

  if (!Array.isArray(planWeeks) || planWeeks.length === 0) {
    return {
      success: false,
      error: "The plan_weeks array is empty. You must include metadata for every week of the plan with detail_level, target_km, and target_sessions.",
    };
  }

  // Enums and dates are checked here, before the transaction: a bad value
  // used to throw out of Prisma mid-generation and reach the model as "the
  // tool crashed", with no hint which of seventy workouts was wrong.
  const problems: string[] = [];
  if (!parseIsoDay(startDate)) problems.push(`start_date ${JSON.stringify(startDate)} is not an ISO date`);
  if (raceDate && !parseIsoDay(raceDate)) problems.push(`race_date ${JSON.stringify(raceDate)} is not an ISO date`);
  planWeeks.forEach((w, i) => {
    if (!parseIsoDay(w?.start_date)) problems.push(`plan_weeks[${i}].start_date ${JSON.stringify(w?.start_date)} is not an ISO date`);
    if (!Number.isInteger(Number(w?.week_number))) problems.push(`plan_weeks[${i}].week_number ${JSON.stringify(w?.week_number)} is not an integer`);
  });
  workouts.forEach((w, i) => {
    if (!parseIsoDay(w?.date)) problems.push(`workouts[${i}].date ${JSON.stringify(w?.date)} is not an ISO date`);
    if (w?.workout_type && !isWorkoutType(w.workout_type)) problems.push(`workouts[${i}].workout_type "${w.workout_type}" is not one of ${WORKOUT_TYPES.join(", ")}`);
    if (w?.activity_type && !isActivityKind(w.activity_type)) problems.push(`workouts[${i}].activity_type "${w.activity_type}" is not one of ${ACTIVITY_KINDS.join(", ")}`);
    if (w?.target_duration_min != null && !Number.isFinite(Number(w.target_duration_min))) problems.push(`workouts[${i}].target_duration_min ${JSON.stringify(w.target_duration_min)} is not a number`);
  });
  if (problems.length > 0) {
    return {
      success: false,
      error:
        `The plan was NOT created — ${problems.length} value(s) are invalid: ${problems.slice(0, 8).join("; ")}` +
        `${problems.length > 8 ? `; and ${problems.length - 8} more` : ""}. Fix them and call generate_plan again with the full plan.`,
    };
  }
  // The column is an integer; a fractional duration made the whole insert fail.
  for (const w of workouts) {
    if (w.target_duration_min != null) w.target_duration_min = Math.round(Number(w.target_duration_min));
  }

  // Apply plan directly (Brocco should have asked for verbal confirmation first)
  const payload = {
    plan_name: planName,
    goal,
    race_date: raceDate,
    start_date: startDate,
    phases,
    plan_weeks: planWeeks,
    workouts,
  };

  const result = await applyPlanGeneration(userId, payload);

  syncWorkoutsInBackground(userId); // push the fresh plan's first weeks to the watch calendar

  return {
    success: true,
    data: {
      planId: result.planId,
      summary,
      planName: result.planName,
      totalWorkouts: workouts.length,
      totalPhases: phases.length,
      totalWeeks: planWeeks.length,
    },
    notification: {
      type: "plan_created",
      message: (await notifyT(userId)).t("notify.planCreated", { name: result.planName }),
    },
  };
}

// --- add_weekly_tasks ---

async function handleAddWeeklyTasks(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const tasks = (input.tasks || []) as Array<{
    week_number: number;
    description: string;
    category: string;
  }>;

  if (!Array.isArray(tasks) || tasks.length === 0) {
    return { success: false, error: "No tasks provided" };
  }

  const activePlan = await prisma.plan.findFirst({
    where: { userId, status: "active" },
    select: { id: true },
  });

  if (!activePlan) {
    return { success: false, error: "No active plan. Create a plan first." };
  }

  // week_number must name a week of this plan. It was written unchecked, and
  // a task filed under a week the plan does not have shows up nowhere.
  const [planWeeks, workoutWeeks, existing] = await Promise.all([
    prisma.planWeek.findMany({ where: { planId: activePlan.id }, select: { weekNumber: true } }),
    prisma.plannedWorkout.findMany({ where: { planId: activePlan.id }, distinct: ["weekNumber"], select: { weekNumber: true } }),
    prisma.weeklyTask.findMany({ where: { planId: activePlan.id }, select: { weekNumber: true, description: true, category: true } }),
  ]);
  // Legacy plans have no PlanWeek rows; their weeks are the ones workouts carry.
  const knownWeeks = new Set((planWeeks.length > 0 ? planWeeks : workoutWeeks).map((w) => w.weekNumber));

  const validCategories = ["strength", "mobility", "nutrition", "recovery", "sport", "other"];
  type Category = "strength" | "mobility" | "nutrition" | "recovery" | "sport" | "other";
  const taskKey = (weekNumber: number, category: string, description: string) =>
    `${weekNumber}|${category}|${description.replace(/\s+/g, " ").trim().toLowerCase()}`;
  const taken = new Set(existing.map((e) => taskKey(e.weekNumber, e.category, e.description)));

  const problems: string[] = [];
  const taskData: Array<{ planId: string; weekNumber: number; description: string; category: Category; status: "pending" }> = [];
  let alreadyThere = 0;
  tasks.forEach((task, i) => {
    const weekNumber = Number(task?.week_number);
    const description = String(task?.description ?? "").trim();
    if (!Number.isInteger(weekNumber) || (knownWeeks.size > 0 && !knownWeeks.has(weekNumber))) {
      problems.push(`tasks[${i}].week_number ${JSON.stringify(task?.week_number)} is not a week of the active plan`);
      return;
    }
    if (!description) {
      problems.push(`tasks[${i}].description is empty`);
      return;
    }
    const category = (validCategories.includes(task.category) ? task.category : "other") as Category;
    // A retried call (or the same task listed twice) adds nothing.
    const key = taskKey(weekNumber, category, description);
    if (taken.has(key)) {
      alreadyThere++;
      return;
    }
    taken.add(key);
    taskData.push({ planId: activePlan.id, weekNumber, description, category, status: "pending" });
  });

  if (problems.length > 0) {
    const weeksList = [...knownWeeks].sort((a, b) => a - b);
    return {
      success: false,
      error:
        `No tasks were added: ${problems.join("; ")}.` +
        (weeksList.length > 0 ? ` The plan's weeks are ${weeksList[0]}–${weeksList[weeksList.length - 1]}.` : ""),
    };
  }

  if (taskData.length === 0) {
    // Nothing written by this call, so no notification.
    return {
      success: true,
      data: { tasksCreated: 0, alreadyThere, note: "These tasks are already on the plan for that week — nothing was added again." },
    };
  }

  await prisma.weeklyTask.createMany({ data: taskData });

  const { t } = await notifyT(userId);
  return {
    success: true,
    data: { tasksCreated: taskData.length, alreadyThere },
    notification: {
      type: "tasks_added",
      message:
        taskData.length === 1
          ? t("notify.tasksAdded.one")
          : t("notify.tasksAdded.many", { count: taskData.length }),
    },
  };
}

// --- Life planner tools ---

import {
  parseWall,
  formatTimeShort,
  getAgenda,
  renderAgendaText,
  todayInTimezone,
  nowInTimezone,
  wallDateString,
  addDaysWall,
} from "@/lib/schedule";
import { validateWorkoutDefinition, describeWorkoutValidation, estimateDurationMin } from "@/lib/guided-workout";
import { userTranslator } from "@/lib/i18n-server";
import { consolidateCoachingNotesIfLarge } from "@/lib/coaching-notes";
import { validateRecipeInput, describeRecipeValidation, recipeMatches, normalizeStaples } from "@/lib/recipes";
import type { EventCategory, RecurrenceFreq } from "@prisma/client";

const EVENT_CATEGORIES = ["work", "family", "training", "social", "health", "birthday", "other"];
const RECURRENCE_FREQS = ["none", "daily", "weekly", "monthly", "yearly"];

/**
 * Strict wall-time parse for model-supplied dates. The model occasionally
 * emits things like "next Tuesday" — that must become a correctable tool
 * error, not an Invalid Date that explodes inside Prisma and 502s the
 * whole capture.
 */
function parseWallStrict(s: unknown): Date | null {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?/.test(s)) return null;
  const d = parseWall(s);
  return isNaN(d.getTime()) ? null : d;
}

function parseStartInput(start: string, allDayFlag?: boolean): { startAt: Date; allDay: boolean } | null {
  const startAt = parseWallStrict(start);
  if (!startAt) return null;
  const allDay = allDayFlag ?? start.length <= 10;
  return { startAt, allDay };
}

/** "Mon, 7 Sep" / "Mo., 7. Sept." — wall dates, in the user's language. */
function eventDateShort(dateStr: string, lang: Lang): string {
  return fmtDate(dateStr, lang, { weekday: "short", day: "numeric", month: "short" });
}

function eventToast(title: string, startAt: Date, allDay: boolean, lang: Lang): string {
  const dateStr = startAt.toISOString().slice(0, 10);
  const time = allDay ? "" : ` ${formatTimeShort(startAt.toISOString().slice(0, 16))}`;
  return `${title} — ${eventDateShort(dateStr, lang)}${time}`;
}

async function handleManageEvent(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const action = input.action as string;
  const { t, lang } = await notifyT(userId);
  const rec = (input.recurrence || {}) as { freq?: string; interval?: number; until?: string; count?: number };
  const recurrenceFreq = (RECURRENCE_FREQS.includes(rec.freq || "") ? rec.freq : "none") as RecurrenceFreq;

  if (action === "create") {
    if (!input.title || !input.start) {
      return { success: false, error: "title and start are required to create an event" };
    }
    const parsed = parseStartInput(input.start as string, input.all_day as boolean | undefined);
    if (!parsed) {
      return { success: false, error: `Invalid start "${input.start}" — use 'yyyy-MM-ddTHH:mm' or 'yyyy-MM-dd', resolving relative dates yourself` };
    }
    const { startAt, allDay } = parsed;
    const endAt = input.end ? parseWallStrict(input.end) : null;
    if (input.end && !endAt) {
      return { success: false, error: `Invalid end "${input.end}" — use 'yyyy-MM-ddTHH:mm'` };
    }
    const event = await prisma.event.create({
      data: {
        userId,
        title: input.title as string,
        location: (input.location as string) || null,
        notes: (input.notes as string) || null,
        category: (EVENT_CATEGORIES.includes(input.category as string) ? input.category : "other") as EventCategory,
        startAt,
        endAt,
        allDay,
        recurrence: recurrenceFreq,
        recurrenceInterval: rec.interval && rec.interval > 0 ? rec.interval : 1,
        recurrenceUntil: rec.until ? parseWallStrict(rec.until) : null,
        recurrenceCount: rec.count || null,
        reminderMinutes: input.reminder_minutes != null ? Number(input.reminder_minutes) : null,
      },
    });
    return {
      success: true,
      data: { event_id: event.id, title: event.title, start: event.startAt.toISOString().slice(0, 16) },
      notification: {
        type: "event_created",
        message: eventToast(event.title, event.startAt, event.allDay, lang),
        data: { id: event.id, domain: "calendar" },
      },
    };
  }

  if (action === "update") {
    // Without this check a missing id means "no filter" to Prisma: any event of the user.
    if (!isUuid(input.event_id)) return { success: false, error: MISSING_ID("event_id") };
    const event = await prisma.event.findFirst({ where: { id: input.event_id, userId } });
    if (!event) return { success: false, error: "Event not found" };

    const data: Record<string, unknown> = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.location !== undefined) data.location = input.location || null;
    if (input.notes !== undefined) data.notes = input.notes || null;
    if (input.category !== undefined && EVENT_CATEGORIES.includes(input.category as string)) data.category = input.category;
    if (input.start !== undefined) {
      const parsed = parseStartInput(input.start as string, input.all_day as boolean | undefined);
      if (!parsed) {
        return { success: false, error: `Invalid start "${input.start}" — use 'yyyy-MM-ddTHH:mm' or 'yyyy-MM-dd'` };
      }
      data.startAt = parsed.startAt;
      if (input.all_day !== undefined || (input.start as string).length <= 10) data.allDay = parsed.allDay;
    } else if (input.all_day !== undefined) {
      data.allDay = !!input.all_day;
    }
    if (input.end !== undefined) {
      if (input.end) {
        const endAt = parseWallStrict(input.end);
        if (!endAt) return { success: false, error: `Invalid end "${input.end}" — use 'yyyy-MM-ddTHH:mm'` };
        data.endAt = endAt;
      } else {
        data.endAt = null;
      }
    }
    if (input.reminder_minutes !== undefined) data.reminderMinutes = input.reminder_minutes != null ? Number(input.reminder_minutes) : null;
    if (input.recurrence !== undefined) {
      data.recurrence = recurrenceFreq;
      data.recurrenceInterval = rec.interval && rec.interval > 0 ? rec.interval : 1;
      data.recurrenceUntil = rec.until ? parseWall(rec.until) : null;
      data.recurrenceCount = rec.count || null;
    }

    const updated = await prisma.event.update({ where: { id: event.id }, data });
    return {
      success: true,
      data: { event_id: updated.id, title: updated.title, start: updated.startAt.toISOString().slice(0, 16) },
      notification: {
        type: "event_updated",
        message: eventToast(updated.title, updated.startAt, updated.allDay, lang),
        data: { id: updated.id, domain: "calendar" },
      },
    };
  }

  if (action === "delete") {
    // Without this check a missing id means "no filter" to Prisma: any event of the user.
    if (!isUuid(input.event_id)) return { success: false, error: MISSING_ID("event_id") };
    const event = await prisma.event.findFirst({ where: { id: input.event_id, userId } });
    if (!event) return { success: false, error: "Event not found" };

    if (input.delete_scope === "occurrence" && event.recurrence !== "none") {
      if (!input.occurrence_date) {
        return { success: false, error: "occurrence_date required when delete_scope=occurrence" };
      }
      const exdates = Array.isArray(event.exdates) ? (event.exdates as string[]) : [];
      const dateStr = (input.occurrence_date as string).slice(0, 10);
      if (!exdates.includes(dateStr)) exdates.push(dateStr);
      await prisma.event.update({ where: { id: event.id }, data: { exdates } });
      return {
        success: true,
        data: { event_id: event.id, removed_occurrence: dateStr },
        notification: {
          type: "event_deleted",
          message: t("notify.eventRemovedOn", { title: event.title, date: eventDateShort(dateStr, lang) }),
          data: { id: event.id, domain: "calendar" },
        },
      };
    }

    await prisma.event.delete({ where: { id: event.id } });
    return {
      success: true,
      data: { event_id: event.id, deleted: true },
      notification: {
        type: "event_deleted",
        message: t("notify.eventDeleted", { title: event.title }),
        data: { id: event.id, domain: "calendar" },
      },
    };
  }

  return { success: false, error: `Unknown manage_event action: ${action}` };
}


async function handleQuerySchedule(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const from = (input.date_from as string)?.slice(0, 10);
  const to = (input.date_to as string)?.slice(0, 10);
  if (!from || !to) return { success: false, error: "date_from and date_to are required" };

  const profile = await prisma.userProfile.findUnique({ where: { userId }, select: { timezone: true } });
  const today = todayInTimezone(profile?.timezone || "Europe/Berlin");

  const agenda = await getAgenda(userId, from, to, { includeRestWorkouts: false });

  // Event titles and locations are athlete-typed (or dictated, or imported)
  // free text: flattened and quoted before they reach the model.
  const schedule = renderAgendaText({
    ...agenda,
    events: agenda.events.map((e) => ({
      ...e,
      title: `«${cleanUntrusted(e.title, 100)}»`,
      location: e.location ? cleanUntrusted(e.location, 80) : e.location,
    })),
  });

  return {
    success: true,
    data: { schedule, today, content_note: `Event titles are shown in «…». ${UNTRUSTED_TOOL_NOTE}` },
  };
}


// --- create_workout ---

async function handleCreateWorkout(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const title = String(input.title || "").trim();
  if (!title || title.length > 80) return { success: false, error: "title is required (max 80 chars)" };

  // The kind lives on the row (list filters, player mode) AND inside the
  // definition (validation applies the yoga rules: time-only holds, no rest).
  const kind: "sc" | "yoga" = input.kind === "yoga" ? "yoga" : "sc";
  const rawDef = input.definition && typeof input.definition === "object" ? { ...(input.definition as object), kind } : input.definition;
  const validated = validateWorkoutDefinition(rawDef);
  if (!validated.ok) return { success: false, error: `Invalid definition: ${describeWorkoutValidation(validated)}` };
  const def = { ...validated.def, kind };

  const durationMin = estimateDurationMin(def);
  const [workout, t] = await Promise.all([
    prisma.guidedWorkout.create({
      data: {
        userId,
        title,
        focus: input.focus ? String(input.focus).slice(0, 60) : null,
        durationMin,
        definition: def as object,
        kind,
        source: "brocco",
      },
    }),
    // The toast is app chrome, so it follows the profile language like the buttons.
    userTranslator(userId),
  ]);

  return {
    success: true,
    data: { workout_id: workout.id, title, kind, duration_min: durationMin, start_url: `/workout?start=${workout.id}` },
    notification: {
      type: "workout_created",
      message: t("workout.readyToast", { title, min: durationMin }),
      data: { id: workout.id, domain: "workout" },
    },
  };
}

// --- manage_recipe ---

/** A stored JSON string list, each entry flattened and bounded for a tool result. */
function cleanList(raw: unknown, maxItems: number, maxChars: number): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is string => typeof v === "string")
    .slice(0, maxItems)
    .map((v) => cleanUntrusted(v, maxChars))
    .filter(Boolean);
}

async function handleManageRecipe(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const action = input.action as string;
  const { t } = await notifyT(userId);

  if (action === "search") {
    const query = String(input.query || "").trim().toLowerCase();
    // In-JS filtering: Prisma JSON filters can't substring-match inside a
    // JSONB string array, and personal libraries are small.
    const all = await prisma.recipe.findMany({
      where: { userId },
      orderBy: [{ timesCooked: "desc" }, { updatedAt: "desc" }],
      take: 300,
      select: { id: true, title: true, tags: true, servings: true, timeMin: true, timesCooked: true, ingredients: true },
    });
    const recipes = (query ? all.filter((r) => recipeMatches(r, query)) : all).slice(0, 10);
    return {
      success: true,
      data: {
        recipes: recipes.map((r) => ({
          recipe_id: r.id,
          title: cleanUntrusted(r.title, 120),
          tags: cleanList(r.tags, 12, 40),
          servings: r.servings,
          time_min: r.timeMin,
          times_cooked: r.timesCooked,
          ingredients: cleanList(r.ingredients, 12, 160),
        })),
        content_note: UNTRUSTED_TOOL_NOTE,
        count: recipes.length,
        hint: recipes.length === 0 ? "No matches in the library — suggest something from general knowledge instead." : "Use action 'get' for full steps.",
      },
    };
  }

  if (action === "get") {
    // Without this check a missing id means "no filter" to Prisma: any recipe of the user.
    if (!isUuid(input.recipe_id)) return { success: false, error: MISSING_ID("recipe_id") };
    const recipe = await prisma.recipe.findFirst({ where: { id: input.recipe_id, userId } });
    if (!recipe) return { success: false, error: "Recipe not found" };
    // Recipe text comes from photo scans, pasted web pages and dictation —
    // the least trustworthy text in the app. It goes to the model flattened
    // (no control characters or line breaks inside a field), bounded, and
    // labelled as content rather than instructions.
    return {
      success: true,
      data: {
        content_note: UNTRUSTED_TOOL_NOTE,
        recipe_id: recipe.id,
        title: cleanUntrusted(recipe.title, 120),
        servings: recipe.servings,
        time_min: recipe.timeMin,
        tags: cleanList(recipe.tags, 12, 40),
        ingredients: cleanList(recipe.ingredients, 60, 200),
        steps: cleanList(recipe.steps, 40, 800),
        notes: recipe.notes ? cleanUntrusted(recipe.notes, 800) : null,
      },
    };
  }

  if (action === "save") {
    const validated = validateRecipeInput({
      title: input.title,
      ingredients: input.ingredients,
      steps: input.steps,
      tags: input.tags,
      servings: input.servings,
      timeMin: input.time_min,
      notes: input.notes,
    });
    if (!validated.ok) return { success: false, error: describeRecipeValidation(validated) };
    const recipe = await prisma.recipe.create({
      data: {
        userId,
        title: validated.recipe.title,
        ingredients: validated.recipe.ingredients,
        steps: validated.recipe.steps,
        tags: validated.recipe.tags,
        servings: validated.recipe.servings,
        timeMin: validated.recipe.timeMin,
        notes: validated.recipe.notes,
        source: "chat",
      },
    });
    return {
      success: true,
      data: { recipe_id: recipe.id, title: recipe.title },
      notification: { type: "recipe_saved", message: t("notify.recipeSaved", { title: recipe.title }), data: { id: recipe.id, domain: "kitchen" } },
    };
  }

  if (action === "cooked") {
    // Without this check a missing id means "no filter" to Prisma: any recipe of the user.
    if (!isUuid(input.recipe_id)) return { success: false, error: MISSING_ID("recipe_id") };
    const recipe = await prisma.recipe.findFirst({ where: { id: input.recipe_id, userId } });
    if (!recipe) return { success: false, error: "Recipe not found" };
    await prisma.recipe.update({ where: { id: recipe.id }, data: { timesCooked: { increment: 1 } } });
    return {
      success: true,
      data: { recipe_id: recipe.id, times_cooked: recipe.timesCooked + 1 },
      notification: { type: "recipe_cooked", message: t("notify.recipeCooked", { title: recipe.title }), data: { id: recipe.id, domain: "kitchen" } },
    };
  }

  if (action === "delete") {
    // Without this check a missing id means "no filter" to Prisma: any recipe of the user.
    if (!isUuid(input.recipe_id)) return { success: false, error: MISSING_ID("recipe_id") };
    const recipe = await prisma.recipe.findFirst({ where: { id: input.recipe_id, userId } });
    if (!recipe) return { success: false, error: "Recipe not found" };
    await prisma.recipe.delete({ where: { id: recipe.id } });
    return {
      success: true,
      data: { recipe_id: recipe.id, deleted: true },
      notification: { type: "recipe_deleted", message: t("notify.recipeDeleted", { title: recipe.title }), data: { id: recipe.id, domain: "kitchen" } },
    };
  }

  if (action === "staples_add" || action === "staples_remove" || action === "staples_list") {
    const profile = await prisma.userProfile.findUnique({
      where: { userId },
      select: { pantryStaples: true },
    });
    let staples = normalizeStaples(profile?.pantryStaples);

    if (action !== "staples_list") {
      const changes = normalizeStaples(input.staples);
      if (changes.length === 0) {
        return { success: false, error: "staples array required (ingredient names)" };
      }
      if (action === "staples_add") {
        staples = normalizeStaples([...staples, ...changes]);
      } else {
        const remove = new Set(changes.map((s) => s.toLowerCase()));
        staples = staples.filter((s) => !remove.has(s.toLowerCase()));
      }
      await prisma.userProfile.update({
        where: { userId },
        data: { pantryStaples: staples },
      });
      return {
        success: true,
        data: { staples },
        notification: {
          type: "staples_updated",
          message:
            action === "staples_add"
              ? t("notify.staplesAdded", { items: changes.join(", ") })
              : t("notify.staplesRemoved", { items: changes.join(", ") }),
          data: { domain: "kitchen" },
        },
      };
    }

    return { success: true, data: { staples } };
  }

  return { success: false, error: `Unknown manage_recipe action: ${action}` };
}

// --- save_profile ---

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    const tVal = target[key];
    const sVal = source[key];
    // null deletes: the coach's only way to retire a note that no longer applies
    if (sVal === null) {
      delete result[key];
      continue;
    }
    if (
      tVal && sVal &&
      typeof tVal === "object" && !Array.isArray(tVal) &&
      typeof sVal === "object" && !Array.isArray(sVal)
    ) {
      result[key] = deepMerge(tVal as Record<string, unknown>, sVal as Record<string, unknown>);
    } else {
      result[key] = sVal;
    }
  }
  return result;
}

const PROFILE_FIELDS = [
  "name",
  "years_running",
  "weekly_km_baseline",
  "goal_race",
  "goal_race_date",
  "goal_time",
  "timezone",
  "primary_sport",
  "hr_max_bpm",
] as const;

/** The `saved_fields` identifiers the model sees, as words for the chip. */
function profileFieldLabel(field: string, t: ServerT): string {
  const equipment = field.match(/^equipment \((\d+)\)$/);
  if (equipment) return t("notify.field.equipment", { count: Number(equipment[1]) });
  const known = PROFILE_FIELDS.find((f) => f === field);
  return known ? t(`notify.field.${known}`) : field;
}

async function handleSaveProfile(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const profile = await prisma.userProfile.findUnique({ where: { userId } });
  if (!profile) {
    return { success: false, error: "User profile not found" };
  }

  // Everything is validated BEFORE anything is written: the name used to be
  // saved first and a later bad field then failed the call, leaving half a
  // save behind an error message.
  const updateData: Record<string, unknown> = {};
  const savedFields: string[] = [];
  const invalid: string[] = [];
  let newName: string | null = null;

  if (input.name !== undefined) {
    const name = String(input.name ?? "").trim();
    if (!name || name.length > 80) invalid.push("name must be 1-80 characters");
    else {
      newName = name; // lives on the user row, not the profile
      savedFields.push("name");
    }
  }
  if (input.years_running !== undefined) {
    const n = Number(input.years_running);
    if (!Number.isFinite(n) || n < 0 || n > 90) invalid.push(`years_running ${JSON.stringify(input.years_running)} is not a number of years`);
    else {
      updateData.yearsRunning = Math.round(n);
      savedFields.push("years_running");
    }
  }
  if (input.weekly_km_baseline !== undefined) {
    const n = Number(input.weekly_km_baseline);
    if (!Number.isFinite(n) || n < 0 || n > 500) invalid.push(`weekly_km_baseline ${JSON.stringify(input.weekly_km_baseline)} is not a weekly km figure`);
    else {
      updateData.weeklyKmBaseline = n;
      savedFields.push("weekly_km_baseline");
    }
  }
  if (input.goal_race !== undefined) {
    updateData.goalRace = input.goal_race as string;
    savedFields.push("goal_race");
  }
  if (input.goal_race_date !== undefined) {
    const d = parseIsoDay(input.goal_race_date);
    if (!d) invalid.push(`goal_race_date ${JSON.stringify(input.goal_race_date)} is not an ISO date (YYYY-MM-DD)`);
    else {
      updateData.goalRaceDate = d;
      savedFields.push("goal_race_date");
    }
  }
  if (input.goal_time !== undefined) {
    updateData.goalTime = input.goal_time as string;
    savedFields.push("goal_time");
  }
  if (input.timezone !== undefined) {
    // Every date in the app is computed through this value. An unknown zone
    // ("CET", "+02:00", "Berlin") used to be stored as given, after which
    // the Intl formatters threw and each caller fell back to UTC on its own.
    const tz = typeof input.timezone === "string" ? input.timezone.trim() : "";
    if (!isValidTimeZone(tz)) invalid.push(`timezone ${JSON.stringify(input.timezone)} is not an IANA timezone name such as "Europe/Berlin" or "America/New_York"`);
    else {
      updateData.timezone = tz;
      savedFields.push("timezone");
    }
  }
  if (input.hr_max_bpm !== undefined) {
    const bpm = Number(input.hr_max_bpm);
    if (!Number.isFinite(bpm) || bpm < 100 || bpm > 230) invalid.push(`hr_max_bpm ${JSON.stringify(input.hr_max_bpm)} must be between 100 and 230`);
    else {
      updateData.hrMaxBpm = Math.round(bpm);
      savedFields.push("hr_max_bpm");
    }
  }
  if (input.primary_sport !== undefined) {
    const sport = String(input.primary_sport).trim().toLowerCase();
    // "running" is the default persona — store null so runners stay on the
    // unchanged classic prompt.
    updateData.primarySport = sport && sport !== "running" ? sport : null;
    savedFields.push("primary_sport");
  }
  if (input.training_equipment !== undefined) {
    // Replaces rather than appends — the tool description says so, and the
    // normaliser drops blanks and case-insensitive duplicates either way.
    const equipment = normalizeEquipment(input.training_equipment);
    updateData.trainingEquipment = equipment;
    savedFields.push(`equipment (${equipment.length})`);
  }

  // Deep-merge coaching_notes_update into existing coaching_notes
  if (input.coaching_notes_update && typeof input.coaching_notes_update === "object" && !Array.isArray(input.coaching_notes_update)) {
    const existing = (profile.coachingNotes as Record<string, unknown>) || {};
    // Keys starting with "_" are the consolidation archive (coaching-notes.ts)
    // — bookkeeping the coach never sees and must not be able to overwrite.
    const incoming = Object.fromEntries(
      Object.entries(input.coaching_notes_update as Record<string, unknown>).filter(([k]) => !k.startsWith("_"))
    );
    if (Object.keys(incoming).length > 0) {
      updateData.coachingNotes = deepMerge(existing, incoming);
      savedFields.push("coaching_notes");
    }
  }

  if (invalid.length > 0) {
    return {
      success: false,
      error: `Nothing was saved — ${invalid.join("; ")}. Correct ${invalid.length === 1 ? "it" : "them"} and call save_profile again with all the fields.`,
    };
  }

  // No recognised field means nothing is written. Returning success here
  // produced a "Profile updated: " badge over an unchanged profile — the same
  // false success the plan tools had. (`savedFields`, not `updateData`: a
  // call with only `name` writes the user row and leaves updateData empty,
  // and was told "Nothing was saved" after its name had been saved.)
  if (savedFields.length === 0) {
    return {
      success: false,
      error:
        "Nothing was saved — none of the supplied keys are fields save_profile can write. " +
        "Supported: name, years_running, weekly_km_baseline, goal_race, goal_race_date, goal_time, primary_sport, timezone, hr_max_bpm, training_equipment, coaching_notes_update. " +
        "Anything else belongs in coaching_notes_update.",
    };
  }

  if (newName !== null) {
    await prisma.user.update({ where: { id: userId }, data: { name: newName } });
  }
  if (Object.keys(updateData).length > 0) {
    await prisma.userProfile.update({
      where: { userId },
      data: updateData,
    });
  }
  if (updateData.coachingNotes) void consolidateCoachingNotesIfLarge(userId);

  const { t } = await notifyT(userId);
  return {
    success: true,
    data: { saved_fields: savedFields },
    notification: {
      type: "profile_updated",
      message: t("notify.profileUpdated", { fields: savedFields.map((f) => profileFieldLabel(f, t)).join(", ") }),
    },
  };
}

// --- manage_weekly_goals ---

async function handleManageWeeklyGoals(
  input: Record<string, unknown>,
  userId: string
): Promise<ToolResult> {
  const action = String(input.action || "");
  const { t } = await notifyT(userId);
  const profile = await prisma.userProfile.findUnique({
    where: { userId },
    select: { timezone: true },
  });
  const tz = profile?.timezone || "Europe/Berlin";
  const weekStart = input.week_start
    ? weekStartOf(String(input.week_start))
    : currentWeekStart(tz);

  if (action === "list") {
    const goals = await reconcileWeek(userId, weekStart);
    // Read-only: no notification, so it never licenses a "done" claim.
    return { success: true, data: { weekStart: wallDateString(weekStart), goals } };
  }

  if (action === "set") {
    const label = String(input.label || "").trim();
    const category = String(input.category || "");
    const target = Number(input.target_count);
    if (!label) return { success: false, error: "set needs a `label`." };
    if (!["strength", "mobility", "nutrition", "recovery", "sport", "other"].includes(category)) {
      return { success: false, error: `\`category\` must be one of strength, mobility, nutrition, recovery, sport, other — got "${category}".` };
    }
    if (!Number.isFinite(target) || target < 1) {
      return { success: false, error: "set needs a `target_count` of at least 1." };
    }

    const goal = await prisma.weeklyGoal.upsert({
      where: { userId_weekStart_label: { userId, weekStart, label } },
      create: { userId, weekStart, label, category: category as never, targetCount: target },
      update: { category: category as never, targetCount: target },
    });
    const goals = await reconcileWeek(userId, weekStart);
    const mine = goals.find((g) => g.id === goal.id);

    return {
      success: true,
      data: { goal: mine, weekStart: wallDateString(weekStart) },
      notification: {
        type: "goal_set",
        message:
          mine && mine.done > 0
            ? t("notify.goalSetDone", { label, target, done: mine.done })
            : t("notify.goalSet", { label, target }),
      },
    };
  }

  if (action === "remove") {
    const label = String(input.label || "").trim();
    if (!label) return { success: false, error: "remove needs a `label`." };
    const { count } = await prisma.weeklyGoal.deleteMany({ where: { userId, weekStart, label } });
    if (count === 0) {
      return { success: false, error: `No goal called "${label}" in the week starting ${wallDateString(weekStart)}. Nothing was removed.` };
    }
    return {
      success: true,
      data: { removed: label },
      notification: { type: "goal_removed", message: t("notify.goalRemoved", { label }) },
    };
  }

  if (action === "resolve") {
    const activityId = String(input.activity_id || "");
    if (!activityId) return { success: false, error: "resolve needs an `activity_id`." };
    const goalId = input.goal_id ? String(input.goal_id) : null;
    const res = await resolveCredit(userId, activityId, goalId);
    if (!res.ok) return { success: false, error: res.error };
    return {
      success: true,
      data: { activityId, goalId },
      notification: {
        type: "goal_set",
        message: goalId ? t("notify.goalAttributed") : t("notify.goalDetached"),
      },
    };
  }

  return { success: false, error: `Unknown action "${action}". Use set, list, remove or resolve.` };
}
