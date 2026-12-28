import { LlmError, type LlmClient } from "../client/anthropic/anthropicLlmClient.js";
import { TranscriptionError, type Audio, type Transcriber } from "../client/groq/groqTranscriber.js";
import type { Logger } from "../logger/logger.js";
import { timeStage } from "../logger/messageTrace.js";
import { editFoodEntry, type FoodEntry } from "../model/foodEntry.js";
import { areInterchangeable, matchFoodEntries, type FoodEntryDescription } from "../model/foodEntryMatch.js";
import { lastDays, logDateOf } from "../model/logDate.js";
import { averageNutrition, scaleToPortion, sumNutrition, type Nutrition } from "../model/nutrition.js";
import {
  applyProfileUpdate,
  isAllowedWeight,
  missingProfileFields,
  nextSetupQuestion,
  type Profile,
  type ProfileField,
  type ProfileRejection,
  type ProfileUpdate,
  type SetupQuestion,
} from "../model/profile.js";
import type { SummaryNutrient, SummaryRequest } from "../model/summary.js";
import { affectsTargets, areSameTargets, calculateTargets, type Targets } from "../model/targets.js";
import { weightTrend, type WeightTrend } from "../model/weightTrend.js";
import {
  AgentError,
  respondToMessage,
  type AgentRequest,
  type AgentResponse,
  type Correction,
  type EntryTarget,
  type Exchange,
  type ExchangeReply,
} from "./agent.js";
import type { DatedTargets, Repositories, StoredFoodEntry, Transaction, User } from "./repositories.js";

export type MessageService = {
  handleIncomingMessage(message: IncomingMessage): Promise<Reply | undefined>;
};

export type Reply =
  | ({ type: "foodLogged"; transcript?: string } & FoodLog)
  | ({ type: "entriesCorrected"; transcript?: string } & CorrectionLog)
  | ({ type: "weighInLogged"; transcript?: string } & WeighInLog)
  | ({ type: "questionAnswered"; transcript?: string } & Answer)
  | { type: "setupStarted"; profile: Profile; question: SetupQuestion | undefined }
  | ({ type: "profileUpdated"; transcript?: string } & ProfileSave)
  | { type: "agentText"; transcript?: string; text: string }
  | { type: "agentFailed"; transcript?: string }
  | { type: "voiceNoteTooLong"; durationSeconds: number; maxVoiceNoteSeconds: number }
  | { type: "emptyVoiceNote" }
  | { type: "transcriptionFailed" };

export type WeighInLog = {
  weightLb: number;
  // With this weigh-in counted.
  trend: WeightTrend | undefined;
  targetRatePctPerWeek: number | undefined;
  agentText: string;
};

export type Answer = {
  request: SummaryRequest;
  summary: Summary;
  today: string;
  agentText: string;
};

export type Summary = DaySummary | WeekSummary | WeightSummary;

export type DaySummary = {
  topic: "day_totals" | "day_foods";
  logDate: string;
  nutrient: SummaryNutrient;
  entries: LoggedEntry[];
  // Undefined for a day from before the first targets.
  targets: Targets | undefined;
  // Empty once setup is finished.
  missingProfileFields: ProfileField[];
};

export type WeekSummary = {
  topic: "last_7_days";
  nutrient: SummaryNutrient;
  // Earliest first, ending today. A day without entries has no total.
  days: { logDate: string; total: Nutrition | undefined; targets: Targets | undefined }[];
  // Over the days with entries. Leaves out today, which isn't over yet.
  average: { dayCount: number; nutrition: Nutrition } | undefined;
};

export type WeightSummary = {
  topic: "weight_trend";
  latestWeighIn: { logDate: string; weightLb: number } | undefined;
  trend: WeightTrend | undefined;
  targetRatePctPerWeek: number | undefined;
};

export type FoodLog = TouchedDays & {
  // The entries this message logged, in the order the agent listed them.
  logged: LoggedEntry[];
  today: string;
  agentText: string;
  // Only on the first log of a day, while setup is unfinished.
  missingProfileFields?: ProfileField[];
};

export type CorrectionLog = TouchedDays & {
  edited: { before: LoggedEntry; after: LoggedEntry }[];
  deleted: LoggedEntry[];
  unresolved: UnresolvedTarget[];
  today: string;
  agentText: string;
};

// An entry to correct that wasn't clear, so nothing was changed for it.
export type UnresolvedTarget = {
  reason: "notFound" | "ambiguous";
  // Undefined for an entry given by ID.
  description: FoodEntryDescription | undefined;
  // The entries that fit, or every entry on that day if none does.
  candidates: (LoggedEntry & { id: number })[];
};

// The days a message changed the entries of.
export type TouchedDays = {
  // Earliest first.
  touchedDays: string[];
  // Every entry on those days, including ones from earlier messages.
  dayEntries: (Nutrition & Pick<LoggedEntry, "logDate">)[];
  // The targets in effect on each of those days. Days from before the first targets are left out.
  dayTargets: (Targets & Pick<LoggedEntry, "logDate">)[];
};

export type ProfileSave = {
  // Includes defaults the update brought in.
  changes: Profile;
  rejections: ProfileRejection[];
  // With the changes applied.
  profile: Profile;
  // Undefined once nothing is missing, or when agentText already asks the user something.
  question: SetupQuestion | undefined;
  completedSetup: boolean;
  // Only when the changes led to different targets. The first ones, set when setup is finished, don't count.
  targetChange?: TargetChange;
  agentText: string;
};

export type TargetChange = { oldTargets: Targets; newTargets: Targets };

export type LoggedEntry = Pick<
  FoodEntry,
  "logDate" | "mealType" | "foodName" | "quantity" | "unit" | "grams" | "assumptions"
> &
  Nutrition;

export type IncomingMessage = {
  telegramUserId: number;
  telegramUpdateId: number;
  telegramMessageId: number;
  // When Telegram received the message, not when it's handled, so a backlog after downtime still lands on the right day.
  sentAt: Date;
  input: UserInput;
};

export type UserInput =
  // The /start command.
  | { type: "start" }
  | { type: "text"; text: string }
  | { type: "voice"; voiceNote: VoiceNote };

export type VoiceNote = {
  durationSeconds: number;
  // Lazy, so a resent or over-long voice note is never downloaded.
  download(): Promise<Audio>;
};

export type MessageServiceDependencies = {
  logger: Logger;
  repositories: Repositories;
  transaction: Transaction;
  transcriber: Transcriber;
  llm: LlmClient;
  maxVoiceNoteSeconds: number;
  defaultTimeZone: string;
  retryLeftOutFoods: boolean;
};

export function createMessageService({
  logger,
  repositories,
  transaction,
  transcriber,
  llm,
  maxVoiceNoteSeconds,
  defaultTimeZone,
  retryLeftOutFoods,
}: MessageServiceDependencies): MessageService {
  return {
    async handleIncomingMessage(message) {
      const { input } = message;
      logger.info(
        {
          inputType: input.type,
          ...(input.type === "text" && { textLength: input.text.length }),
          ...(input.type === "voice" && { voiceNoteSeconds: input.voiceNote.durationSeconds }),
        },
        "Incoming message",
      );

      if (input.type === "voice" && input.voiceNote.durationSeconds > maxVoiceNoteSeconds) {
        const { durationSeconds } = input.voiceNote;
        logger.warn({ voiceNoteSeconds: durationSeconds, maxVoiceNoteSeconds }, "Skipped an over-long voice note");
        return { type: "voiceNoteTooLong", durationSeconds, maxVoiceNoteSeconds };
      }

      const user = await repositories.users.findOrCreate(message.telegramUserId);
      // Fast path for handling committed redeliveries of the user's message; the unique insert below handles concurrent duplicates.
      if (await repositories.incomingMessages.find(user.id, message.telegramMessageId)) {
        logSkippedRedelivery(message);
        return undefined;
      }

      const profile = await findProfile(user);
      if (input.type === "start") {
        return await storeWithReply(message, user.id, "/start", async () => ({
          type: "setupStarted",
          profile,
          question: nextSetupQuestion(profile),
        }));
      }

      const timeZone = profile.timeZone ?? defaultTimeZone;
      const today = logDateOf(message.sentAt, timeZone);
      // Outside the transaction, so no connection or row lock is held while external services respond.
      // Nothing is written before this succeeds, so a failed attempt leaves no trace and its redelivery is processed.
      const text = input.type === "text" ? input.text : await tryTranscribe(input.voiceNote);
      if (text === undefined) return { type: "transcriptionFailed" };
      // Not stored, so a redelivery is transcribed again.
      if (input.type === "voice" && text === "") return { type: "emptyVoiceNote" };
      const todayEntries = await repositories.foodEntries.findByLogDates(user.id, [today]);
      const agentResponse = await tryRespond({
        message: text,
        sentAt: message.sentAt,
        timeZone,
        today,
        profile,
        todayEntries,
        recentExchanges: await findRecentExchanges(user.id, message.sentAt),
      });
      if (agentResponse === undefined) {
        return input.type === "voice" ? { type: "agentFailed", transcript: text } : { type: "agentFailed" };
      }

      const reply = await storeWithReply(message, user.id, text, async (transactionRepositories, incomingMessageId) => {
        const context: MessageContext = {
          userId: user.id,
          incomingMessageId,
          sentAt: message.sentAt,
          today,
          profile,
          isFirstLogToday: todayEntries.length === 0,
        };
        if (agentResponse.profileUpdate) {
          return await saveProfile(transactionRepositories, context, agentResponse.profileUpdate, agentResponse.text);
        }
        if (agentResponse.weighIn) {
          return await saveWeighIn(transactionRepositories, context, agentResponse.weighIn.weightLb, agentResponse.text);
        }
        if (agentResponse.corrections) {
          return await saveCorrections(transactionRepositories, context, agentResponse.corrections, agentResponse.text);
        }
        if (agentResponse.foodEntries.length > 0) {
          return await saveFoodEntries(transactionRepositories, context, agentResponse);
        }
        if (agentResponse.summaryRequest) {
          const { summaryRequest: request, text: agentText } = agentResponse;
          const summary = await summarize(transactionRepositories, context, request);
          return { type: "questionAnswered", request, summary, today, agentText };
        }
        return { type: "agentText", text: agentResponse.text };
      });
      return reply && input.type === "voice" ? { ...reply, transcript: text } : reply;
    },
  };

  async function findProfile(user: User): Promise<Profile> {
    const latestWeighIn = await repositories.weighIns.findLatest(user.id);
    return { ...user.profile, weightLb: latestWeighIn?.weightLb };
  }

  // Stores the message, whatever `save` writes and the reply together, or nothing at all.
  async function storeWithReply(
    message: IncomingMessage,
    userId: number,
    text: string,
    save: (repositories: Repositories, incomingMessageId: number) => Promise<SavedReply>,
  ): Promise<SavedReply | undefined> {
    return await transaction(async (transactionRepositories) => {
      const { incomingMessages } = transactionRepositories;
      const stored = await incomingMessages.create({
        userId,
        telegramUpdateId: message.telegramUpdateId,
        telegramMessageId: message.telegramMessageId,
        inputType: message.input.type === "voice" ? "voice" : "text",
        text,
      });
      // A copy that arrived alongside this one got here first.
      if (!stored) {
        logSkippedRedelivery(message);
        return undefined;
      }
      const reply = await save(transactionRepositories, stored.id);
      await incomingMessages.updateReply(stored.id, exchangeReplyOf(reply));
      return reply;
    });
  }

  async function tryTranscribe(voiceNote: VoiceNote): Promise<string | undefined> {
    try {
      return await transcribeVoiceNote(voiceNote);
    } catch (err) {
      if (!(err instanceof TranscriptionError)) throw err;
      logger.error({ err }, "Transcription failed, so nothing was logged");
      return undefined;
    }
  }

  async function tryRespond(request: AgentRequest): Promise<AgentResponse | undefined> {
    try {
      return await respondToMessage(llm, request, logger, { retryLeftOutFoods });
    } catch (err) {
      if (!(err instanceof LlmError || err instanceof AgentError)) throw err;
      logger.error({ err }, "The agent failed, so nothing was logged");
      return undefined;
    }
  }

  async function findRecentExchanges(userId: number, sentAt: Date): Promise<Exchange[]> {
    const since = new Date(sentAt.getTime() - RECENT_EXCHANGES_WINDOW_MS);
    const messages = await repositories.incomingMessages.findRecentReplied(userId, since, RECENT_EXCHANGES_LIMIT);
    return messages.reverse().map(({ createdAt, text, reply }) => ({ at: createdAt, message: text, reply }));
  }

  async function saveProfile(
    transactionRepositories: Repositories,
    { userId, sentAt, today, profile }: MessageContext,
    update: ProfileUpdate,
    agentText: string,
  ): Promise<SavedReply> {
    const { users, weighIns } = transactionRepositories;
    const { changes, rejections } = applyProfileUpdate(profile, update, today);
    const updatedProfile = { ...profile, ...changes };
    // The update can bring in a new timezone, which can make it another day.
    const logDate = logDateOf(sentAt, updatedProfile.timeZone ?? defaultTimeZone);

    const { weightLb, ...userChanges } = changes;
    if (Object.keys(userChanges).length > 0) await users.updateProfile(userId, userChanges);
    if (weightLb !== undefined) await weighIns.upsert({ userId, logDate, weightLb, measuredAt: sentAt });
    // Field names only: the values are personal.
    logger.info({ savedFields: Object.keys(changes), rejections }, "Updated the profile");
    const targetChange = await updateTargets(transactionRepositories, userId, profile, changes, logDate);

    const question = nextSetupQuestion(updatedProfile);
    return {
      type: "profileUpdated",
      changes,
      rejections,
      profile: updatedProfile,
      question: agentText === "" ? question : undefined,
      completedSetup: question === undefined && nextSetupQuestion(profile) !== undefined,
      ...(targetChange && { targetChange }),
      agentText,
    };
  }

  async function saveWeighIn(
    transactionRepositories: Repositories,
    context: MessageContext,
    weightLb: number,
    agentText: string,
  ): Promise<SavedReply> {
    const { userId, sentAt, today, profile } = context;
    // During setup the weight can answer a setup question, and an out-of-range one is refused as a profile's is.
    if (missingProfileFields(profile).length > 0 || !isAllowedWeight(weightLb)) {
      return await saveProfile(transactionRepositories, context, { weightLb }, agentText);
    }
    const { weighIns } = transactionRepositories;
    await weighIns.upsert({ userId, logDate: today, weightLb, measuredAt: sentAt });
    logger.info("Logged a weigh-in");
    return {
      type: "weighInLogged",
      weightLb,
      trend: weightTrend(await weighIns.findAll(userId), today),
      targetRatePctPerWeek: profile.targetRatePctPerWeek,
      agentText,
    };
  }

  async function saveFoodEntries(
    transactionRepositories: Repositories,
    context: MessageContext,
    agentResponse: AgentResponse,
  ): Promise<SavedReply> {
    const { foodEntries } = transactionRepositories;
    const logged = await foodEntries.create(
      agentResponse.foodEntries.map((entry) => ({
        ...entry,
        ...scaleToPortion(entry.per100g, entry.grams),
        userId: context.userId,
        incomingMessageId: context.incomingMessageId,
        eatenAt: context.sentAt,
      })),
    );
    logger.info({ entryCount: logged.length }, "Logged food entries");

    const days = await findTouchedDays(transactionRepositories, context, logged);
    const missing = missingProfileFields(context.profile);
    const remindAboutSetup = missing.length > 0 && context.isFirstLogToday && days.touchedDays.includes(context.today);
    return {
      type: "foodLogged",
      logged,
      ...days,
      today: context.today,
      agentText: agentResponse.text,
      ...(remindAboutSetup && { missingProfileFields: missing }),
    };
  }

  async function saveCorrections(
    transactionRepositories: Repositories,
    context: MessageContext,
    corrections: Correction[],
    agentText: string,
  ): Promise<SavedReply> {
    const { foodEntries } = transactionRepositories;
    // Every target is resolved before anything changes, so one correction can't affect what another one matches.
    const { resolved, unresolved } = await resolveCorrections(transactionRepositories, context.userId, corrections);

    const edited: { before: StoredFoodEntry; after: StoredFoodEntry }[] = [];
    const deleted: StoredFoodEntry[] = [];
    for (const { correction, entry } of resolved) {
      if (correction.type === "delete") {
        await foodEntries.delete(entry.id);
        deleted.push(entry);
      } else {
        const after = editFoodEntry(entry, correction.edit);
        await foodEntries.update(after);
        edited.push({ before: entry, after });
      }
    }
    logger.info(
      { editedCount: edited.length, deletedCount: deleted.length, unresolvedCount: unresolved.length },
      "Corrected food entries",
    );

    const changedEntries = [...edited.flatMap(({ before, after }) => [before, after]), ...deleted];
    return {
      type: "entriesCorrected",
      edited,
      deleted,
      unresolved,
      ...(await findTouchedDays(transactionRepositories, context, changedEntries)),
      today: context.today,
      agentText,
    };
  }

  async function resolveCorrections(
    transactionRepositories: Repositories,
    userId: number,
    corrections: Correction[],
  ): Promise<{ resolved: { correction: Correction; entry: StoredFoodEntry }[]; unresolved: UnresolvedTarget[] }> {
    const resolved: { correction: Correction; entry: StoredFoodEntry }[] = [];
    const unresolved: UnresolvedTarget[] = [];
    const givenIds = new Set(corrections.flatMap(({ target }) => (target.type === "id" ? [target.id] : [])));
    for (const correction of corrections) {
      const { matches, dayEntries } = await findMatches(transactionRepositories, userId, correction.target);
      const description = correction.target.type === "description" ? correction.target.description : undefined;
      // The agent often describes an entry it also gave the ID of, which must not correct a similar entry as well.
      if (description && matches.some(({ id }) => givenIds.has(id))) continue;
      if (matches.length === 0) {
        unresolved.push({ reason: "notFound", description, candidates: dayEntries });
      } else if (!areInterchangeable(matches)) {
        unresolved.push({ reason: "ambiguous", description, candidates: matches });
      } else {
        // The agent sometimes lists an entry twice. Only a second identical entry makes that two corrections.
        const entry = matches.findLast(({ id }) => !resolved.some((other) => other.entry.id === id));
        if (entry) resolved.push({ correction, entry });
      }
    }
    return { resolved, unresolved: withoutRepeatedTargets(unresolved) };
  }

  async function findMatches(
    { foodEntries }: Repositories,
    userId: number,
    target: EntryTarget,
  ): Promise<{ matches: StoredFoodEntry[]; dayEntries: StoredFoodEntry[] }> {
    if (target.type === "id") {
      const entry = await foodEntries.find(userId, target.id);
      return { matches: entry ? [entry] : [], dayEntries: [] };
    }
    const dayEntries = await foodEntries.findByLogDates(userId, [target.description.logDate]);
    return { matches: matchFoodEntries(dayEntries, target.description), dayEntries };
  }

  async function summarize(
    transactionRepositories: Repositories,
    context: MessageContext,
    { topic, logDate, nutrient }: SummaryRequest,
  ): Promise<Summary> {
    switch (topic) {
      case "day_totals":
      case "day_foods": {
        const [targets] = await findDayTargets(transactionRepositories, context, [logDate]);
        return {
          topic,
          logDate,
          nutrient,
          entries: await transactionRepositories.foodEntries.findByLogDates(context.userId, [logDate]),
          targets,
          missingProfileFields: missingProfileFields(context.profile),
        };
      }
      case "last_7_days":
        return await summarizeWeek(transactionRepositories, context, nutrient);
      case "weight_trend":
        return await summarizeWeight(transactionRepositories, context);
    }
  }

  async function summarizeWeek(
    transactionRepositories: Repositories,
    context: MessageContext,
    nutrient: SummaryNutrient,
  ): Promise<WeekSummary> {
    const { userId, today } = context;
    const logDates = lastDays(today, 7);
    const entries = await transactionRepositories.foodEntries.findByLogDates(userId, logDates);
    const dayTargets = await findDayTargets(transactionRepositories, context, logDates);
    const days = logDates.map((logDate) => {
      const dayEntries = entries.filter((entry) => entry.logDate === logDate);
      return {
        logDate,
        total: dayEntries.length === 0 ? undefined : sumNutrition(dayEntries),
        targets: dayTargets.find((targets) => targets.logDate === logDate),
      };
    });
    const finishedTotals = days.flatMap(({ logDate, total }) => (total && logDate !== today ? [total] : []));
    const nutrition = averageNutrition(finishedTotals);
    return {
      topic: "last_7_days",
      nutrient,
      days,
      average: nutrition && { dayCount: finishedTotals.length, nutrition },
    };
  }

  async function summarizeWeight(
    { weighIns }: Repositories,
    { userId, today, profile }: MessageContext,
  ): Promise<WeightSummary> {
    return {
      topic: "weight_trend",
      latestWeighIn: await weighIns.findLatest(userId),
      trend: weightTrend(await weighIns.findAll(userId), today),
      targetRatePctPerWeek: profile.targetRatePctPerWeek,
    };
  }

  async function findTouchedDays(
    transactionRepositories: Repositories,
    context: MessageContext,
    entries: Pick<FoodEntry, "logDate">[],
  ): Promise<TouchedDays> {
    const touchedDays = [...new Set(entries.map((entry) => entry.logDate))].sort();
    return {
      touchedDays,
      dayEntries: await transactionRepositories.foodEntries.findByLogDates(context.userId, touchedDays),
      dayTargets: await findDayTargets(transactionRepositories, context, touchedDays),
    };
  }

  async function findDayTargets(
    transactionRepositories: Repositories,
    { userId, profile, today }: MessageContext,
    logDates: string[],
  ): Promise<TouchedDays["dayTargets"]> {
    // Creates them for a profile completed before targets existed.
    const targets = await findOrCreateTargets(transactionRepositories, userId, profile, today);
    return logDates.flatMap((logDate) => {
      const inEffect = targets.find(({ effectiveFrom }) => effectiveFrom <= logDate);
      return inEffect ? [{ ...inEffect, logDate }] : [];
    });
  }

  async function updateTargets(
    transactionRepositories: Repositories,
    userId: number,
    profile: Profile,
    changes: Profile,
    today: string,
  ): Promise<TargetChange | undefined> {
    const updatedProfile = { ...profile, ...changes };
    // For a profile completed before targets existed, this first stores the ones it had until now.
    const [current] = await findOrCreateTargets(transactionRepositories, userId, profile, today);
    if (current === undefined) {
      await findOrCreateTargets(transactionRepositories, userId, updatedProfile, today);
      return undefined;
    }
    if (!affectsTargets(changes)) return undefined;
    const calculated = calculateTargets(updatedProfile, today);
    if (calculated === undefined || areSameTargets(calculated, current)) return undefined;
    // After a move west, today can be before the current targets' first day, and they would win over an earlier date.
    const effectiveFrom = today < current.effectiveFrom ? current.effectiveFrom : today;
    await transactionRepositories.targets.create({ ...calculated, userId, effectiveFrom, source: "manual" });
    logger.info("Recalculated the targets");
    return { oldTargets: current, newTargets: calculated };
  }

  // Latest first, and empty until setup is finished.
  async function findOrCreateTargets(
    { targets }: Repositories,
    userId: number,
    profile: Profile,
    today: string,
  ): Promise<DatedTargets[]> {
    const existing = await targets.findAll(userId);
    if (existing.length > 0 || missingProfileFields(profile).length > 0) return existing;
    const calculated = calculateTargets(profile, today);
    if (calculated === undefined) return existing;
    const initial: DatedTargets = { ...calculated, userId, effectiveFrom: today, source: "initial" };
    await targets.create(initial);
    logger.info("Set the initial targets");
    return [initial];
  }

  function logSkippedRedelivery(message: IncomingMessage) {
    logger.warn(
      { telegramUpdateId: message.telegramUpdateId, telegramMessageId: message.telegramMessageId },
      "Skipped a message that was already received",
    );
  }

  async function transcribeVoiceNote(voiceNote: VoiceNote): Promise<string> {
    const audio = await timeStage("download", () => voiceNote.download());
    const transcript = await timeStage("stt", () => transcriber.transcribe(audio));
    logger.info(
      { voiceNoteSeconds: voiceNote.durationSeconds, transcriptLength: transcript.length },
      "Transcribed a voice note",
    );
    return transcript;
  }
}

// Kept short on purpose: more history lets vague references ("same again") resolve to older meals,
// and makes every request bigger (PRD §6 principle 3).
const RECENT_EXCHANGES_LIMIT = 6;
const RECENT_EXCHANGES_WINDOW_MS = 2 * 60 * 60 * 1000;

type MessageContext = {
  userId: number;
  incomingMessageId: number;
  sentAt: Date;
  today: string;
  // As it was before this message.
  profile: Profile;
  isFirstLogToday: boolean;
};

type SavedReply = Extract<
  Reply,
  {
    type:
      | "foodLogged"
      | "entriesCorrected"
      | "weighInLogged"
      | "questionAnswered"
      | "setupStarted"
      | "profileUpdated"
      | "agentText";
  }
>;

function withoutRepeatedTargets(unresolved: UnresolvedTarget[]): UnresolvedTarget[] {
  const byDescription = new Map(unresolved.map((target) => [JSON.stringify(target.description), target]));
  return [...byDescription.values()];
}

function exchangeReplyOf(reply: SavedReply): ExchangeReply {
  switch (reply.type) {
    case "foodLogged":
      return { logged: reply.logged, text: reply.agentText };
    case "entriesCorrected": {
      const candidates = new Map(reply.unresolved.flatMap((target) => target.candidates).map((entry) => [entry.id, entry]));
      return {
        logged: [],
        correction: {
          edited: reply.edited.map(({ after }) => after),
          deleted: reply.deleted,
          ...(reply.unresolved.length > 0 && { candidates: [...candidates.values()] }),
        },
        text: reply.agentText,
      };
    }
    case "weighInLogged":
      return { logged: [], weighIn: { weightLb: reply.weightLb }, text: reply.agentText };
    case "questionAnswered":
      return { logged: [], summary: reply.request, text: reply.agentText };
    case "setupStarted":
      return { logged: [], setup: { saved: [], asked: reply.question?.missing ?? [] }, text: "" };
    case "profileUpdated": {
      const saved = Object.keys(reply.changes) as ProfileField[];
      return { logged: [], setup: { saved, asked: reply.question?.missing ?? [] }, text: reply.agentText };
    }
    case "agentText":
      return { logged: [], text: reply.text };
  }
}
