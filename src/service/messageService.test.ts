import { describe, expect, it } from "vitest";
import { createMessageService, type IncomingMessage, type UserInput, type VoiceNote } from "./messageService.js";
import { LlmError, type LlmClient, type LlmRequest, type LlmResponse } from "../client/anthropic/anthropicLlmClient.js";
import { TranscriptionError, type Audio, type Transcriber } from "../client/groq/groqTranscriber.js";
import { createLogger } from "../logger/logger.js";
import type {
  FoodEntryRecord,
  FoodEntryRepository,
  NewFoodEntryRecord,
} from "../repository/foodEntryRepository.js";
import type {
  IncomingMessageRecord,
  IncomingMessageRepository,
  NewIncomingMessageRecord,
  RepliedIncomingMessageRecord,
} from "../repository/incomingMessageRepository.js";
import type { UserRepository } from "../repository/userRepository.js";

describe("messageService", () => {
  it("finds or creates the sender's users row", async () => {
    const messages = messageService();
    await messages.service.handleIncomingMessage(incoming({ telegramUserId: 42 }));
    expect(messages.findOrCreateCalls).toEqual([42]);
  });

  it("stores the message against the sender's users row", async () => {
    const messages = messageService();
    await messages.service.handleIncomingMessage(incoming({ telegramUpdateId: 100, telegramMessageId: 9 }));
    expect(messages.createCalls).toEqual([{ userId: 1, telegramUpdateId: 100, telegramMessageId: 9, inputType: "text", text: "hello" }]);
  });

  it("returns no reply for a message that was already stored", async () => {
    const messages = messageService({ alreadyStored: true });
    expect(await messages.service.handleIncomingMessage(incoming())).toBeUndefined();
  });

  it("returns no reply, saving no entries, when a concurrent copy of the message is stored first", async () => {
    const messages = messageService({ storedConcurrently: true, llmResponse: logFoodEntries(toast()) });
    expect(await messages.service.handleIncomingMessage(incoming())).toBeUndefined();
    expect(messages.foodEntryCreateCalls).toEqual([]);
  });

  describe("text messages", () => {
    it("replies with the agent's text when nothing is logged", async () => {
      const messages = messageService({ llmResponse: { text: "How much did you have?", toolCalls: [] } });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: text("I had some of that") }));
      expect(reply).toStrictEqual({ type: "agentText", text: "How much did you have?" });
      expect(messages.foodEntryCreateCalls).toEqual([]);
    });

    it("sends the text to Claude with the local time, its meal, today's and yesterday's log_date and the log_food_entries tool", async () => {
      const messages = messageService();
      await messages.service.handleIncomingMessage(
        incoming({ sentAt: new Date("2026-12-21T08:14:00Z"), input: text("two eggs") }),
      );
      const [request] = messages.completeCalls;
      expect(request!.userMessage).toBe(
        [
          "Local time: Mon, 21 Dec 2026, 08:14 (UTC)",
          "Meal for the local time: breakfast",
          "Today's log_date: 2026-12-21 (Mon)",
          "Yesterday's log_date: 2026-12-20 (Sun)",
          "",
          "Today's entries: none",
          "",
          "Recent exchanges: none",
          "",
          "Message:",
          "two eggs",
        ].join("\n"),
      );
      expect(request!.system).toContain("log_food_entries");
      expect(request!.tools.map((tool) => tool.name)).toEqual(["log_food_entries"]);
    });

    it("counts yesterday back from today's log_date, not the clock date, just after midnight", async () => {
      const messages = messageService({ defaultTimeZone: "America/Toronto" });
      // 01:00 in Toronto on 22 Dec is still the 21 Dec log_date, so yesterday is 20 Dec.
      await messages.service.handleIncomingMessage(incoming({ sentAt: new Date("2026-12-22T06:00:00Z") }));
      expect(messages.completeCalls[0]!.userMessage).toContain(
        "Today's log_date: 2026-12-21 (Mon)\nYesterday's log_date: 2026-12-20 (Sun)\n",
      );
    });

    it("gives Claude the meal for the local time in the default timezone", async () => {
      const messages = messageService({ defaultTimeZone: "America/Toronto" });
      // 18:30 UTC is 13:30 in Toronto.
      await messages.service.handleIncomingMessage(incoming({ sentAt: new Date("2026-12-21T18:30:00Z") }));
      expect(messages.completeCalls[0]!.userMessage).toContain("Meal for the local time: lunch\n");
    });

    it("doesn't call Claude for a resent message", async () => {
      const messages = messageService({ alreadyStored: true });
      await messages.service.handleIncomingMessage(incoming({ input: text("hi") }));
      expect(messages.completeCalls).toEqual([]);
    });
  });

  describe("conversation memory", () => {
    it("stores the reply on the message as data", async () => {
      const messages = messageService({ llmResponse: { ...logFoodEntries(toast()), text: "Nice." } });
      await messages.service.handleIncomingMessage(incoming({ input: text("2 slices of toast") }));
      expect(messages.storedMessages).toMatchObject([
        {
          text: "2 slices of toast",
          reply: {
            logged: [
              {
                logDate: "2026-12-21",
                mealType: "breakfast",
                foodName: "Whole-wheat toast",
                quantity: 2,
                unit: "slices",
                grams: 64,
                calories: 160,
                assumptions: "Assumed whole-wheat bread.",
              },
            ],
            text: "Nice.",
          },
        },
      ]);
    });

    it("sends Claude the entries an earlier exchange logged, with the agent's text", async () => {
      const messages = messageService({ llmResponse: { ...logFoodEntries(toast()), text: "Nice." } });
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 1, input: text("toast") }));
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2 }));
      expect(messages.completeCalls[1]!.userMessage).toContain(
        [
          "<bot>",
          "Logged breakfast on 2026-12-21: Whole-wheat toast, 2 slices (64 g), 160 kcal. Assumed whole-wheat bread.",
          "Nice.",
          "</bot>",
        ].join("\n"),
      );
    });

    it("sends today's entries to Claude with their IDs", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(toast(), cottageCheese()) });
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 1 }));
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2 }));
      expect(messages.completeCalls[1]!.userMessage).toContain(
        [
          "Today's entries:",
          "- #1 breakfast: Whole-wheat toast, 2 slices (64 g), 160 kcal",
          "- #2 breakfast: Cottage cheese 2%, 200 g (200 g), 162 kcal",
        ].join("\n"),
      );
    });

    it("leaves entries from other days out of today's entries", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(toast({ log_date: "2026-12-20" })) });
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 1 }));
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2 }));
      expect(messages.completeCalls[1]!.userMessage).toContain("Today's entries: none\n");
    });

    it("sends earlier exchanges to Claude, oldest first, with their local time", async () => {
      const messages = messageService({ llmResponse: { text: "Noted.", toolCalls: [] } });
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 1, input: text("first") }));
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2, input: text("second") }));
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 3, input: text("third") }));
      expect(messages.completeCalls[2]!.userMessage).toContain(
        [
          "Recent exchanges, oldest first:",
          '<exchange time="08:00">',
          "<user>\nfirst\n</user>",
          "<bot>\nNoted.\n</bot>",
          "</exchange>",
          '<exchange time="08:00">',
          "<user>\nsecond\n</user>",
          "<bot>\nNoted.\n</bot>",
          "</exchange>",
          "",
          "Message:\nthird",
        ].join("\n"),
      );
    });

    it("asks for at most 6 exchanges from the 2 hours before the message", async () => {
      const messages = messageService();
      await messages.service.handleIncomingMessage(incoming({ sentAt: new Date("2026-12-21T10:30:00Z") }));
      expect(messages.findRecentRepliedCalls).toEqual([
        { userId: 1, since: new Date("2026-12-21T08:30:00Z"), limit: 6 },
      ]);
    });
  });

  describe("food logging", () => {
    it("saves each entry with its per-100 g values and the macros scaled by grams", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(toast()) });
      await messages.service.handleIncomingMessage(
        incoming({ sentAt: new Date("2026-12-21T08:14:00Z"), input: text("2 slices of toast") }),
      );
      expect(messages.foodEntryCreateCalls).toEqual([
        [
          {
            userId: 1,
            incomingMessageId: 1,
            logDate: "2026-12-21",
            eatenAt: new Date("2026-12-21T08:14:00Z"),
            mealType: "breakfast",
            foodName: "Whole-wheat toast",
            quantity: 2,
            unit: "slices",
            grams: 64,
            gramsSource: "llm_estimate",
            caloriesPer100g: 250,
            proteinPer100g: 12.5,
            carbsPer100g: 43.75,
            fatPer100g: 3.125,
            alcoholPer100g: 0,
            calories: 160,
            proteinG: 8,
            carbsG: 28,
            fatG: 2,
            alcoholG: 0,
            assumptions: "Assumed whole-wheat bread.",
          },
        ],
      ]);
    });

    it("marks grams the user stated as stated", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(cottageCheese()) });
      await messages.service.handleIncomingMessage(incoming({ input: text("200 g cottage cheese") }));
      expect(messages.foodEntryCreateCalls[0]![0]!.gramsSource).toBe("stated");
    });

    it("keeps a log_date the agent gives for another day", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(toast({ log_date: "2026-12-20" })) });
      await messages.service.handleIncomingMessage(incoming({ sentAt: new Date("2026-12-21T08:14:00Z") }));
      expect(messages.foodEntryCreateCalls[0]![0]!.logDate).toBe("2026-12-20");
    });

    it("asks Claude again when log_date is missing, rather than assuming today", async () => {
      const messages = messageService({
        earlierLlmResponses: [logFoodEntries(toast({ log_date: undefined }))],
        llmResponse: logFoodEntries(toast({ log_date: "2026-12-20" })),
      });
      await messages.service.handleIncomingMessage(incoming({ input: text("two slices of toast last night") }));
      expect(messages.foodEntryCreateCalls.flat().map((entry) => entry.logDate)).toEqual(["2026-12-20"]);
      expect(messages.completeCalls).toHaveLength(2);
    });

    it("replies with the logged entries in the agent's order, today's log_date and the agent's text", async () => {
      const messages = messageService({
        llmResponse: logFoodEntries(toast(), cottageCheese()),
        llmText: "Solid protein start.",
      });
      const reply = await messages.service.handleIncomingMessage(
        incoming({ sentAt: new Date("2026-12-21T08:14:00Z"), input: text("toast and cottage cheese") }),
      );
      expect(reply).toMatchObject({
        type: "foodLogged",
        logged: [
          { foodName: "Whole-wheat toast", calories: 160, assumptions: "Assumed whole-wheat bread." },
          { foodName: "Cottage cheese 2%", calories: 162, assumptions: null },
        ],
        today: "2026-12-21",
        agentText: "Solid protein start.",
      });
    });

    it("saves every item of several meals from one call, each with its own meal type and log_date", async () => {
      const messages = messageService({
        llmResponse: logFoodEntries(
          toast({ log_date: "2026-12-20", meal_type: "snack" }),
          cottageCheese(),
          toast({ food_name: "Apple", quantity: 1, unit: "apple", meal_type: "snack" }),
        ),
      });
      await messages.service.handleIncomingMessage(
        incoming({
          sentAt: new Date("2026-12-21T12:00:00Z"),
          input: text("yesterday I had toast as a snack, today cottage cheese for breakfast and an apple as a snack"),
        }),
      );
      expect(messages.foodEntryCreateCalls).toHaveLength(1);
      expect(
        messages.foodEntryCreateCalls[0]!.map(({ foodName, quantity, unit, mealType, logDate }) => ({
          foodName,
          quantity,
          unit,
          mealType,
          logDate,
        })),
      ).toEqual([
        { foodName: "Whole-wheat toast", quantity: 2, unit: "slices", mealType: "snack", logDate: "2026-12-20" },
        { foodName: "Cottage cheese 2%", quantity: 200, unit: "g", mealType: "breakfast", logDate: "2026-12-21" },
        { foodName: "Apple", quantity: 1, unit: "apple", mealType: "snack", logDate: "2026-12-21" },
      ]);
    });

    it("saves an entry once when Claude repeats it for the same words of the message", async () => {
      const banana = toast({ user_words: "a medium banana", food_name: "Banana" });
      const messages = messageService({ llmResponse: logFoodEntries(banana, banana) });
      await messages.service.handleIncomingMessage(incoming({ input: text("Had a medium banana") }));
      expect(messages.foodEntryCreateCalls.flat()).toHaveLength(1);
    });

    it.each([
      ["different words", "a coffee and another coffee later", { user_words: "a coffee" }, { user_words: "another coffee later" }],
      ["words the message repeats", "A coffee, then a coffee", { user_words: "a coffee" }, { user_words: "a coffee" }],
      ["another meal", "a coffee at breakfast and lunch", { meal_type: "breakfast" }, { meal_type: "lunch" }],
      ["another day", "a coffee yesterday and today", { log_date: "2026-12-20" }, { log_date: "2026-12-21" }],
      ["another food", "coffee with milk", { food_name: "Coffee" }, { food_name: "Milk" }],
    ])("saves both of two similar entries for %s", async (_, message, first, second) => {
      const coffee = { user_words: message, food_name: "Coffee" };
      const messages = messageService({
        llmResponse: logFoodEntries(toast({ ...coffee, ...first }), toast({ ...coffee, ...second })),
      });
      await messages.service.handleIncomingMessage(incoming({ input: text(message) }));
      expect(messages.foodEntryCreateCalls.flat()).toHaveLength(2);
    });

    it("includes entries from earlier messages in the day's entries", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(cottageCheese()) });
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 1 }));
      const reply = await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2 }));
      expect(reply).toMatchObject({
        type: "foodLogged",
        logged: [{ calories: 162 }],
        dayEntries: [{ calories: 162 }, { calories: 162 }],
      });
    });

    it.each([
      ["entries is a string", { entries: JSON.stringify([toast()]) }],
      ["it adds a filler entry with quantity 0", { entries: [toast(), toast({ quantity: 0, grams: 0.01 })] }],
    ])("asks Claude again, saving only the second answer, when %s", async (_, input) => {
      const malformed = { text: "", toolCalls: [{ name: "log_food_entries", input }] };
      const messages = messageService({ earlierLlmResponses: [malformed], llmResponse: logFoodEntries(toast()) });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: text("two slices of toast") }));
      expect(reply).toMatchObject({
        type: "foodLogged",
        logged: [{ foodName: "Whole-wheat toast", quantity: 2 }],
      });
      expect(messages.foodEntryCreateCalls.flat()).toHaveLength(1);
      expect(messages.completeCalls).toHaveLength(2);
      expect(messages.completeCalls[1]).toEqual(messages.completeCalls[0]);
    });

    describe("when Claude logs one food and the message has other words", () => {
      const message = incoming({ input: text("two slices of toast with 200 g of cottage cheese") });

      it("asks again and saves only the second answer when it has more foods", async () => {
        const messages = messageService({
          earlierLlmResponses: [logFoodEntries(toast())],
          llmResponse: logFoodEntries(toast(), cottageCheese()),
        });
        expect(await messages.service.handleIncomingMessage(message)).toMatchObject({
          type: "foodLogged",
          logged: [{ foodName: "Whole-wheat toast" }, { foodName: "Cottage cheese 2%" }],
        });
        expect(messages.foodEntryCreateCalls.flat()).toHaveLength(2);
        expect(messages.completeCalls).toHaveLength(2);
      });

      it.each([
        ["logs no more foods", logFoodEntries(toast({ food_name: "Bread" }))],
        ["is malformed", logFoodEntries(toast({ grams: -5 }))],
        ["is a question", { text: "Which bread?", toolCalls: [] }],
      ])("keeps the first answer when the second %s", async (_, second) => {
        const messages = messageService({ earlierLlmResponses: [logFoodEntries(toast())], llmResponse: second });
        expect(await messages.service.handleIncomingMessage(message)).toMatchObject({
          type: "foodLogged",
          logged: [{ foodName: "Whole-wheat toast" }],
        });
        expect(messages.completeCalls).toHaveLength(2);
      });

      it("asks only once when retryLeftOutFoods is off", async () => {
        const messages = messageService({ llmResponse: logFoodEntries(toast()), retryLeftOutFoods: false });
        await messages.service.handleIncomingMessage(message);
        expect(messages.completeCalls).toHaveLength(1);
      });
    });

    describe("when an entry's calories don't match its macros", () => {
      const message = incoming({ input: text("two slices of toast") });
      const mismatched = toast({ calories_per_100g: "120" });

      it("asks again and saves only the second answer when its calories match", async () => {
        const messages = messageService({
          earlierLlmResponses: [logFoodEntries(mismatched)],
          llmResponse: logFoodEntries(toast()),
          retryLeftOutFoods: false,
        });
        expect(await messages.service.handleIncomingMessage(message)).toMatchObject({
          type: "foodLogged",
          logged: [{ calories: 160 }],
        });
        expect(messages.foodEntryCreateCalls.flat()).toHaveLength(1);
        expect(messages.completeCalls).toHaveLength(2);
      });

      it.each([
        ["doesn't match either", logFoodEntries(toast({ calories_per_100g: "100" }))],
        ["logs another number of foods", logFoodEntries(toast(), cottageCheese())],
        ["is malformed", logFoodEntries(toast({ grams: -5 }))],
        ["is a question", { text: "Which bread?", toolCalls: [] }],
      ])("keeps the first answer when the second %s", async (_, second) => {
        const messages = messageService({ earlierLlmResponses: [logFoodEntries(mismatched)], llmResponse: second });
        expect(await messages.service.handleIncomingMessage(message)).toMatchObject({
          type: "foodLogged",
          logged: [{ calories: 76.8 }],
        });
        expect(messages.completeCalls).toHaveLength(2);
      });
    });

    it.each(["Two slices of toast!", "This morning I had two slices of toast for breakfast"])(
      "asks Claude only once when the entry covers the message: %s",
      async (message) => {
        const messages = messageService({ llmResponse: logFoodEntries(toast()) });
        await messages.service.handleIncomingMessage(incoming({ input: text(message) }));
        expect(messages.completeCalls).toHaveLength(1);
      },
    );

    it("replies that it failed, saving nothing, when the tool input is invalid twice", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(toast({ grams: -5 })) });
      expect(await messages.service.handleIncomingMessage(incoming())).toEqual({ type: "agentFailed" });
      expect(messages.foodEntryCreateCalls).toEqual([]);
      expect(messages.completeCalls).toHaveLength(2);
    });

    it("replies that it failed, saving nothing, when Claude still fails after retries", async () => {
      const messages = messageService({ llmError: new LlmError("Claude request failed: 529 overloaded") });
      expect(await messages.service.handleIncomingMessage(incoming())).toEqual({ type: "agentFailed" });
      expect(messages.createCalls).toEqual([]);
      expect(messages.foodEntryCreateCalls).toEqual([]);
      expect(messages.completeCalls).toHaveLength(1);
    });

    it("shows the transcript when Claude fails on a voice note, so the owner sees what was heard", async () => {
      const messages = messageService({ transcript: "two eggs", llmError: new LlmError("Claude request failed") });
      expect(await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }))).toEqual({
        type: "agentFailed",
        transcript: "two eggs",
      });
    });

    it("rethrows an error that isn't Claude's, so the bot's error handler sees it", async () => {
      const messages = messageService({ llmError: new Error("bug") });
      await expect(messages.service.handleIncomingMessage(incoming())).rejects.toThrow("bug");
    });

    it("replies that it failed when Claude calls an unknown tool", async () => {
      const messages = messageService({
        llmResponse: { text: "", toolCalls: [{ name: "delete_everything", input: {} }] },
      });
      expect(await messages.service.handleIncomingMessage(incoming())).toEqual({ type: "agentFailed" });
    });

    it("saves the message and its entries inside one transaction", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(toast()) });
      await messages.service.handleIncomingMessage(incoming());
      expect(messages.writesOutsideTransaction).toBe(0);
      expect(messages.transactionCount).toBe(1);
    });

    it("calls Claude and the transcriber before the transaction opens", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(toast()) });
      await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      expect(messages.externalCallsInTransaction).toBe(0);
    });
  });

  describe("voice notes", () => {
    it("replies with the transcript alongside the agent's reply", async () => {
      const messages = messageService({
        transcript: "two slices of toast",
        llmResponse: { text: "Which bread?", toolCalls: [] },
      });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      expect(reply).toStrictEqual({ type: "agentText", transcript: "two slices of toast", text: "Which bread?" });
    });

    it("replies with the transcript alongside the logged entries", async () => {
      const messages = messageService({ transcript: "two slices of toast", llmResponse: logFoodEntries(toast()) });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      expect(reply).toMatchObject({ type: "foodLogged", transcript: "two slices of toast" });
    });

    it("sends the transcript to Claude as the user's message", async () => {
      const messages = messageService({ transcript: "two slices of toast" });
      await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      expect(messages.completeCalls[0]!.userMessage).toMatch(/Message:\ntwo slices of toast$/);
    });

    it("sends the downloaded audio to the transcriber", async () => {
      const messages = messageService();
      const audio: Audio = { data: new Blob(["ogg bytes"]), fileName: "voice-note.ogg" };
      await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote({ audio })) }));
      expect(messages.transcribeCalls).toEqual([audio]);
    });

    it("stores the message with its transcript as its text, but not its audio", async () => {
      const messages = messageService({ transcript: "two slices of toast" });
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 3, input: voice(voiceNote()) }));
      expect(messages.createCalls).toEqual([
        { userId: 1, telegramUpdateId: 1, telegramMessageId: 3, inputType: "voice", text: "two slices of toast" },
      ]);
    });

    it("neither downloads nor transcribes a resent voice note", async () => {
      const messages = messageService({ alreadyStored: true });
      const note = voiceNote();
      expect(await messages.service.handleIncomingMessage(incoming({ input: voice(note) }))).toBeUndefined();
      expect(note.downloads).toBe(0);
      expect(messages.transcribeCalls).toEqual([]);
    });

    it("declines a voice note over the limit without downloading or transcribing it", async () => {
      const messages = messageService({ maxVoiceNoteSeconds: 60 });
      const note = voiceNote({ durationSeconds: 61 });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: voice(note) }));
      expect(reply).toStrictEqual({ type: "voiceNoteTooLong", durationSeconds: 61, maxVoiceNoteSeconds: 60 });
      expect(note.downloads).toBe(0);
      expect(messages.transcribeCalls).toEqual([]);
      expect(messages.completeCalls).toEqual([]);
    });

    it("declines a voice note over the limit without touching the database", async () => {
      const messages = messageService({ maxVoiceNoteSeconds: 60 });
      await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote({ durationSeconds: 61 })) }));
      expect(messages.findOrCreateCalls).toEqual([]);
      expect(messages.createCalls).toEqual([]);
    });

    it("transcribes a voice note exactly at the limit", async () => {
      const messages = messageService({ maxVoiceNoteSeconds: 60, transcript: "ok" });
      await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote({ durationSeconds: 60 })) }));
      expect(messages.transcribeCalls).toHaveLength(1);
    });

    it("says so, without calling Claude, when the transcript is empty", async () => {
      const messages = messageService({ transcript: "" });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      expect(reply).toStrictEqual({ type: "emptyVoiceNote" });
      expect(messages.completeCalls).toEqual([]);
    });

    it("replies that transcription failed, storing nothing and without calling Claude", async () => {
      const messages = messageService({ transcriptionError: new TranscriptionError("Groq failed with 503") });
      const reply = await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      expect(reply).toStrictEqual({ type: "transcriptionFailed" });
      expect(messages.createCalls).toEqual([]);
      expect(messages.completeCalls).toEqual([]);
    });

    it("rethrows an error that isn't the transcriber's, so the bot's error handler sees it", async () => {
      const messages = messageService({ transcriptionError: new Error("bug") });
      const result = messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }));
      await expect(result).rejects.toThrow("bug");
    });
  });
});

function messageService({
  alreadyStored = false,
  storedConcurrently = false,
  transcript = "hello",
  transcriptionError,
  earlierLlmResponses = [],
  llmResponse = { text: "Hi!", toolCalls: [] } as LlmResponse,
  llmText,
  llmError,
  maxVoiceNoteSeconds = 120,
  defaultTimeZone = "UTC",
  retryLeftOutFoods = true,
}: {
  alreadyStored?: boolean;
  // The early check misses the message, but the insert in the transaction finds it.
  storedConcurrently?: boolean;
  transcript?: string;
  transcriptionError?: Error;
  // Returned in order before `llmResponse`, which answers every later call.
  earlierLlmResponses?: LlmResponse[];
  llmResponse?: LlmResponse;
  llmText?: string;
  llmError?: Error;
  maxVoiceNoteSeconds?: number;
  defaultTimeZone?: string;
  retryLeftOutFoods?: boolean;
} = {}) {
  let inTransaction = false;
  let transactionCount = 0;
  let writesOutsideTransaction = 0;
  let externalCallsInTransaction = 0;
  function recordWrite() {
    if (!inTransaction) writesOutsideTransaction += 1;
  }
  function recordExternalCall() {
    if (inTransaction) externalCallsInTransaction += 1;
  }

  const findOrCreateCalls: number[] = [];
  const users: UserRepository = {
    async findOrCreate(telegramUserId) {
      findOrCreateCalls.push(telegramUserId);
      return { id: 1, telegramUserId, createdAt: new Date(), updatedAt: new Date() };
    },
  };

  const createCalls: NewIncomingMessageRecord[] = [];
  const findRecentRepliedCalls: { userId: number; since: Date; limit: number }[] = [];
  const storedMessages: IncomingMessageRecord[] = [];
  const incomingMessages: IncomingMessageRepository = {
    async find(userId, telegramMessageId) {
      return alreadyStored
        ? { id: 1, text: null, reply: null, createdAt: new Date() }
        : undefined;
    },
    async findRecentReplied(userId, since, limit) {
      findRecentRepliedCalls.push({ userId, since, limit });
      return storedMessages
        .filter((record): record is RepliedIncomingMessageRecord => record.text !== null && record.reply !== null)
        .reverse()
        .slice(0, limit);
    },
    async create(values) {
      recordWrite();
      createCalls.push(values);
      if (alreadyStored || storedConcurrently) return undefined;
      const record = {
        id: storedMessages.length + 1,
        createdAt: new Date("2026-12-21T08:00:00Z"),
        reply: null,
        ...values,
      };
      storedMessages.push(record);
      return record;
    },
    async updateReply(id, reply) {
      recordWrite();
      storedMessages.find((record) => record.id === id)!.reply = reply;
    },
  };

  const foodEntryCreateCalls: NewFoodEntryRecord[][] = [];
  const savedEntries: FoodEntryRecord[] = [];
  const foodEntries: FoodEntryRepository = {
    async create(values) {
      recordWrite();
      foodEntryCreateCalls.push(values);
      const created = values.map((value, index) => ({
        ...value,
        id: savedEntries.length + index + 1,
        createdAt: new Date(),
        assumptions: value.assumptions ?? null,
      }));
      savedEntries.push(...created);
      return created;
    },
    async findByLogDates(userId, logDates) {
      return savedEntries.filter((entry) => entry.userId === userId && logDates.includes(entry.logDate));
    },
  };

  const transcribeCalls: Audio[] = [];
  const transcriber: Transcriber = {
    async transcribe(audio) {
      recordExternalCall();
      transcribeCalls.push(audio);
      if (transcriptionError) throw transcriptionError;
      return transcript;
    },
  };

  const completeCalls: LlmRequest[] = [];
  const llm: LlmClient = {
    async complete(request) {
      recordExternalCall();
      completeCalls.push(request);
      if (llmError) throw llmError;
      const earlierResponse = earlierLlmResponses[completeCalls.length - 1];
      if (earlierResponse) return earlierResponse;
      return llmText === undefined ? llmResponse : { ...llmResponse, text: llmText };
    },
  };

  const repositories = { users, incomingMessages, foodEntries };
  const service = createMessageService({
    logger: createLogger("silent"),
    repositories,
    async transaction(work) {
      transactionCount += 1;
      inTransaction = true;
      try {
        return await work(repositories);
      } finally {
        inTransaction = false;
      }
    },
    transcriber,
    llm,
    maxVoiceNoteSeconds,
    defaultTimeZone,
    retryLeftOutFoods,
  });
  return {
    service,
    findOrCreateCalls,
    createCalls,
    findRecentRepliedCalls,
    storedMessages,
    foodEntryCreateCalls,
    transcribeCalls,
    completeCalls,
    get transactionCount() {
      return transactionCount;
    },
    get writesOutsideTransaction() {
      return writesOutsideTransaction;
    },
    get externalCallsInTransaction() {
      return externalCallsInTransaction;
    },
  };
}

function logFoodEntries(...entries: Record<string, unknown>[]): LlmResponse {
  return { text: "", toolCalls: [{ name: "log_food_entries", input: { entries } }] };
}

function toast(overrides: Record<string, unknown> = {}) {
  return {
    user_words: "two slices of toast",
    food_name: "Whole-wheat toast",
    quantity: 2,
    unit: "slices",
    grams: 64,
    grams_stated: false,
    meal_type: "breakfast",
    log_date: "2026-12-21",
    assumption: "Assumed whole-wheat bread.",
    calories_per_100g: "250",
    protein_per_100g: "12.5",
    carbs_per_100g: "43.75",
    fat_per_100g: "3.125",
    alcohol_per_100g: "0",
    ...overrides,
  };
}

function cottageCheese() {
  return {
    user_words: "200 g of cottage cheese",
    food_name: "Cottage cheese 2%",
    quantity: 200,
    unit: "g",
    grams: 200,
    grams_stated: true,
    meal_type: "breakfast",
    log_date: "2026-12-21",
    calories_per_100g: "81",
    protein_per_100g: "12",
    carbs_per_100g: "4.5",
    fat_per_100g: "2",
    alcohol_per_100g: "0",
  };
}

function incoming(overrides: Partial<IncomingMessage> = {}): IncomingMessage {
  return {
    telegramUserId: 1,
    telegramUpdateId: 1,
    telegramMessageId: 1,
    sentAt: new Date("2026-12-21T08:00:00Z"),
    input: text("hello"),
    ...overrides,
  };
}

function text(text: string): UserInput {
  return { type: "text", text };
}

function voice(voiceNote: VoiceNote): UserInput {
  return { type: "voice", voiceNote };
}

function voiceNote({
  durationSeconds = 5,
  audio = { data: new Blob(["ogg"]), fileName: "voice-note.ogg" },
}: { durationSeconds?: number; audio?: Audio } = {}): VoiceNote & { downloads: number } {
  const note = {
    durationSeconds,
    downloads: 0,
    async download() {
      note.downloads += 1;
      return audio;
    },
  };
  return note;
}
