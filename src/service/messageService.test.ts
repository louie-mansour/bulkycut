import { describe, expect, it } from "vitest";
import { createMessageService, type IncomingMessage, type UserInput, type VoiceNote } from "./messageService.js";
import { LlmError, type LlmClient, type LlmRequest, type LlmResponse } from "../client/anthropic/anthropicLlmClient.js";
import { TranscriptionError, type Audio, type Transcriber } from "../client/groq/groqTranscriber.js";
import { createLogger } from "../logger/logger.js";
import type { Profile } from "../model/profile.js";
import type {
  DatedTargets,
  FoodEntryRepository,
  IncomingMessageRepository,
  NewFoodEntry,
  NewMessage,
  RepliedMessage,
  StoredFoodEntry,
  StoredMessage,
  TargetsRepository,
  UserRepository,
  WeighIn,
  WeighInRepository,
} from "./repositories.js";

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
          "Profile:",
          "- sex: male",
          "- date of birth: 1992-03-14",
          "- height: 180 cm",
          "- current weight: 182 lb",
          "- activity level: moderate",
          "- goal: bulk",
          "- target rate: 0.25% of body weight a week",
          "- city: UTC",
          "- daily summary time: 21:00",
          "- weekly check-in day: sunday",
          "Setup is finished",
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
      expect(request!.tools.map((tool) => tool.name)).toContain("log_food_entries");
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
            per100g: { calories: 250, proteinG: 12.5, carbsG: 43.75, fatG: 3.125, alcoholG: 0 },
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
          { foodName: "Cottage cheese 2%", calories: 162, assumptions: undefined },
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
      ["entries is a string", JSON.stringify([toast()])],
      ["it adds a filler entry with quantity 0", [toast(), toast({ quantity: 0, grams: 0.01 })]],
    ])("asks Claude again, saving only the second answer, when %s", async (_, entries) => {
      const input = { has_profile_details: false, has_unanswered_question: false, entries };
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

  describe("corrections", () => {
    it("edits one of today's entries in place, recalculating its macros", async () => {
      const messages = await loggedMessages([toast(), cottageCheese()], [
        editEntries({ entries_by_id: [{ id: 1, changes: [{ field: "quantity", value: "3" }] }] }),
      ]);
      const reply = await messages.send("make that 3 slices");
      expect(reply).toMatchObject({
        type: "entriesCorrected",
        edited: [{ before: { quantity: 2, calories: 160 }, after: { id: 1, quantity: 3, grams: 96, calories: 240 } }],
        deleted: [],
        unresolved: [],
        touchedDays: ["2026-12-21"],
        dayEntries: [{ calories: 240 }, { calories: 162 }],
      });
      expect(messages.foodEntryCreateCalls).toHaveLength(1);
      expect(messages.writesOutsideTransaction).toBe(0);
    });

    it("touches both days when an entry moves to another day", async () => {
      const messages = await loggedMessages([toast(), cottageCheese()], [
        editEntries({ entries_by_id: [{ id: 1, changes: [{ field: "log_date", value: "2026-12-20" }] }] }),
      ]);
      expect(await messages.send("the toast was yesterday")).toMatchObject({
        touchedDays: ["2026-12-20", "2026-12-21"],
        dayEntries: [{ logDate: "2026-12-20" }, { logDate: "2026-12-21" }],
      });
    });

    it("removes several entries for one message, each only once", async () => {
      const messages = await loggedMessages([toast(), cottageCheese()], [deleteEntries({ ids: [1, 2, 2] })]);
      expect(await messages.send("remove all of that")).toMatchObject({
        deleted: [{ id: 1 }, { id: 2 }],
        unresolved: [],
        dayEntries: [],
      });
    });

    it("finds an entry on another day by its description", async () => {
      const yesterday = { log_date: "2026-12-20" };
      const messages = await loggedMessages([toast(yesterday), { ...cottageCheese(), ...yesterday }], [
        deleteEntries({ entries_by_description: [described("toast", yesterday)] }),
      ]);
      expect(await messages.send("remove the toast from yesterday")).toMatchObject({
        deleted: [{ id: 1 }],
        dayEntries: [{ foodName: "Cottage cheese 2%" }],
      });
    });

    it("asks which entry when several fit, then takes the chosen one's ID", async () => {
      const yesterday = { log_date: "2026-12-20" };
      const messages = await loggedMessages([toast(yesterday), toast({ ...yesterday, quantity: 1, grams: 32 })], [
        deleteEntries({ entries_by_description: [described("toast", yesterday)] }),
        deleteEntries({ ids: [2] }),
      ]);
      expect(await messages.send("remove the toast from yesterday")).toMatchObject({
        deleted: [],
        unresolved: [{ reason: "ambiguous", candidates: [{ id: 1 }, { id: 2 }] }],
      });
      expect(await messages.send("the single slice")).toMatchObject({ deleted: [{ id: 2 }], unresolved: [] });
      expect(messages.completeCalls.at(-1)!.userMessage).toContain(
        [
          "Asked which of these entries they meant:",
          "- #1 breakfast on 2026-12-20: Whole-wheat toast, 2 slices (64 g), 160 kcal",
          "- #2 breakfast on 2026-12-20: Whole-wheat toast, 1 slices (32 g), 80 kcal",
        ].join("\n"),
      );
    });

    it("asks which entry when none fits, listing the day's entries", async () => {
      const messages = await loggedMessages([toast(), cottageCheese()], [
        deleteEntries({ entries_by_description: [described("shrimp")] }),
      ]);
      expect(await messages.send("remove the shrimp")).toMatchObject({
        deleted: [],
        unresolved: [{ reason: "notFound", candidates: [{ id: 1 }, { id: 2 }] }],
      });
    });

    it("removes one of two identical entries without asking", async () => {
      const messages = await loggedMessages([toast(), toast()], [
        deleteEntries({ entries_by_description: [described("toast")] }),
      ]);
      expect(await messages.send("remove one of the toasts")).toMatchObject({ deleted: [{ id: 2 }], unresolved: [] });
    });

    it("removes only one of two identical entries when Claude gives its ID and also describes it", async () => {
      const messages = await loggedMessages([toast(), toast()], [
        deleteEntries({ ids: [1], entries_by_description: [described("toast")] }),
      ]);
      expect(await messages.send("remove one of the toasts")).toMatchObject({ deleted: [{ id: 1 }], unresolved: [] });
    });

    it("says an entry is gone when it was removed after it was offered", async () => {
      const yesterday = { log_date: "2026-12-20" };
      const messages = await loggedMessages([toast(yesterday), toast({ ...yesterday, quantity: 1, grams: 32 })], [
        deleteEntries({ entries_by_description: [described("toast", yesterday)] }),
        deleteEntries({ ids: [2] }),
        deleteEntries({ ids: [2] }),
      ]);
      await messages.send("remove the toast from yesterday");
      await messages.send("the single slice");
      expect(await messages.send("the single slice")).toMatchObject({
        deleted: [],
        unresolved: [{ reason: "notFound", candidates: [] }],
      });
    });

    it("tells Claude about earlier corrections", async () => {
      const messages = await loggedMessages([toast(), cottageCheese()], [
        editEntries({ entries_by_id: [{ id: 1, changes: [{ field: "meal_type", value: "lunch" }] }] }),
        deleteEntries({ ids: [2] }),
      ]);
      await messages.send("the toast was lunch");
      await messages.send("remove the cottage cheese");
      await messages.send("thanks");
      const { userMessage } = messages.completeCalls.at(-1)!;
      expect(userMessage).toContain("Changed to lunch on 2026-12-21: Whole-wheat toast, 2 slices (64 g), 160 kcal\n");
      expect(userMessage).toContain("Removed breakfast on 2026-12-21: Cottage cheese 2%, 200 g (200 g), 162 kcal\n");
    });

    it("replaces the food with its own macros", async () => {
      const values = { calories: "270", protein: "10", carbs: "53", fat: "2", alcohol: "0" };
      const changes = [
        { field: "food_name", value: "Bagel" },
        ...Object.entries(values).map(([name, value]) => ({ field: `${name}_per_100g`, value })),
      ];
      const messages = await loggedMessages([toast(), cottageCheese()], [
        editEntries({ entries_by_id: [{ id: 1, changes }] }),
      ]);
      expect(await messages.send("it was a bagel")).toMatchObject({
        edited: [{ after: { foodName: "Bagel", grams: 64, calories: 172.8, assumptions: undefined } }],
      });
    });

    it("asks the user to resend what else the message asked for", async () => {
      const messages = await loggedMessages([toast(), cottageCheese()], [
        deleteEntries({ ids: [1], has_other_requests: true }),
      ]);
      expect(await messages.send("remove the toast and add a banana")).toMatchObject({
        agentText: "I only handled part of that message. Please send the rest again in a separate message.",
      });
    });

    it.each([
      ["an ID it wasn't shown", deleteEntries({ ids: [99] })],
      ["no entry", deleteEntries({})],
      ["no entry to edit", editEntries({})],
      [
        "a new food without its macros",
        editEntries({ entries_by_id: [{ id: 1, changes: [{ field: "food_name", value: "Bagel" }] }] }),
      ],
      ["a quantity of 0", editEntries({ entries_by_id: [{ id: 1, changes: [{ field: "quantity", value: "0" }] }] })],
      [
        "the same entry twice",
        editEntries({
          entries_by_id: ["3", "4"].map((value) => ({ id: 1, changes: [{ field: "quantity", value }] })),
        }),
      ],
    ])("asks Claude again when it corrects %s", async (_, invalid) => {
      const messages = await loggedMessages([toast(), cottageCheese()], [invalid, deleteEntries({ ids: [1] })]);
      expect(await messages.send("remove the toast")).toMatchObject({ type: "entriesCorrected", deleted: [{ id: 1 }] });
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

  describe("/start", () => {
    it("asks a new user for the first group, without calling Claude", async () => {
      const messages = messageService({ profile: {} });
      expect(await messages.service.handleIncomingMessage(incoming({ input: { type: "start" } }))).toMatchObject({
        type: "setupStarted",
        question: { group: "stats", missing: ["sex", "birthDate", "heightCm", "weightLb"] },
      });
      expect(messages.completeCalls).toEqual([]);
    });

    it("resumes at the first group with something missing", async () => {
      const { goal: _, timeZone: __, ...profile } = COMPLETE_PROFILE;
      const messages = messageService({ profile });
      expect(await messages.service.handleIncomingMessage(incoming({ input: { type: "start" } }))).toMatchObject({
        question: { group: "goal", missing: ["goal"], wholeGroup: false },
      });
    });

    it("asks nothing when the profile is complete", async () => {
      const messages = messageService();
      expect(await messages.service.handleIncomingMessage(incoming({ input: { type: "start" } }))).toEqual({
        type: "setupStarted",
        profile: COMPLETE_PROFILE,
        question: undefined,
      });
    });

    it("is stored with what was asked, so Claude sees it in the recent exchanges", async () => {
      const messages = messageService({ profile: {} });
      await messages.service.handleIncomingMessage(incoming({ input: { type: "start" } }));
      expect(messages.storedMessages).toMatchObject([
        {
          text: "/start",
          inputType: "text",
          reply: { logged: [], setup: { saved: [], asked: ["sex", "birthDate", "heightCm", "weightLb"] }, text: "" },
        },
      ]);

      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2 }));
      expect(messages.completeCalls[0]!.userMessage).toContain(
        "<user>\n/start\n</user>\n<bot>\nAsked for: sex, date of birth, height, current weight\n</bot>",
      );
    });

    it("gets no reply when Telegram resends it", async () => {
      const messages = messageService({ alreadyStored: true });
      expect(await messages.service.handleIncomingMessage(incoming({ input: { type: "start" } }))).toBeUndefined();
      expect(messages.createCalls).toEqual([]);
    });
  });

  describe("profile updates", () => {
    it("saves the details, with the weight as a weigh-in, and asks for the next group", async () => {
      const messages = messageService({
        profile: {},
        llmResponse: updateProfile({ sex: "male", birth_date: "1992-03-14", height_cm: "180", weight_lb: "182" }),
      });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        type: "profileUpdated",
        changes: { sex: "male", birthDate: "1992-03-14", heightCm: 180, weightLb: 182 },
        rejections: [],
        question: { group: "goal", wholeGroup: true },
        completedSetup: false,
      });
      expect(messages.userProfile).toEqual({ sex: "male", birthDate: "1992-03-14", heightCm: 180 });
      expect(messages.savedWeighIns).toEqual([
        { userId: 1, logDate: "2026-12-21", weightLb: 182, measuredAt: new Date("2026-12-21T08:00:00Z") },
      ]);
    });

    it("converts feet and inches, stone and pounds", async () => {
      const messages = messageService({
        profile: {},
        llmResponse: updateProfile({ height_ft: "5", height_in: "11", weight_stone: "12", weight_lb: "4" }),
      });
      await messages.service.handleIncomingMessage(incoming());
      expect(messages.userProfile.heightCm).toBeCloseTo(180.34);
      expect(messages.savedWeighIns[0]!.weightLb).toBe(172);
    });

    it("saves the valid details when another is out of range, and asks for it again", async () => {
      const messages = messageService({ profile: {}, llmResponse: updateProfile({ sex: "male", height_cm: "18" }) });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        changes: { sex: "male" },
        rejections: [{ field: "heightCm", reason: "outOfRange" }],
        question: { missing: ["birthDate", "heightCm", "weightLb"] },
      });
      expect(messages.userProfile).toEqual({ sex: "male" });
    });

    it("completes setup with the last detail, and writes the defaults", async () => {
      const { timeZone: _, eodSummaryTime: __, checkinWeekday: ___, ...profile } = COMPLETE_PROFILE;
      const messages = messageService({ profile, llmResponse: updateProfile({ timezone: "America/Toronto" }) });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        question: undefined,
        completedSetup: true,
      });
      expect(messages.userProfile).toMatchObject({
        timeZone: "America/Toronto",
        eodSummaryTime: "21:00",
        checkinWeekday: "sunday",
      });
    });

    it("saves a correction after setup without completing it again", async () => {
      const messages = messageService({ llmResponse: updateProfile({ height_cm: "181" }) });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        changes: { heightCm: 181 },
        question: undefined,
        completedSetup: false,
      });
      expect(messages.userProfile).toMatchObject({ heightCm: 181, sex: "male" });
      expect(messages.savedWeighIns).toEqual([]);
    });

    it("dates the weigh-in in a timezone given in the same message", async () => {
      const messages = messageService({
        profile: {},
        llmResponse: updateProfile({ weight_lb: "182", timezone: "Asia/Tokyo" }),
      });
      // 05:00 on the 22nd in Tokyo.
      await messages.service.handleIncomingMessage(incoming({ sentAt: new Date("2026-12-21T20:00:00Z") }));
      expect(messages.savedWeighIns[0]!.logDate).toBe("2026-12-22");
    });

    it("tells Claude what's saved and what setup is asking for", async () => {
      const messages = messageService({ profile: { sex: "female", heightCm: 170 } });
      await messages.service.handleIncomingMessage(incoming());
      expect(messages.completeCalls[0]!.userMessage).toContain(
        "Profile:\n- sex: female\n- height: 170 cm\nSetup is asking for: date of birth, current weight\n",
      );
    });

    it("stores the names of the saved and asked fields as the reply", async () => {
      const messages = messageService({ profile: {}, llmResponse: updateProfile({ sex: "male" }) });
      await messages.service.handleIncomingMessage(incoming());
      expect(messages.storedMessages).toMatchObject([
        { reply: { logged: [], setup: { saved: ["sex"], asked: ["birthDate", "heightCm", "weightLb"] }, text: "" } },
      ]);
    });

    it("leaves out the next setup question when Claude has a question of its own", async () => {
      const messages = messageService({ profile: {}, llmResponse: updateProfile({ sex: "male" }, "Which is the month?") });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        type: "profileUpdated",
        changes: { sex: "male" },
        question: undefined,
        completedSetup: false,
        agentText: "Which is the month?",
      });
      expect(messages.storedMessages).toMatchObject([
        { reply: { setup: { saved: ["sex"], asked: [] }, text: "Which is the month?" } },
      ]);
    });

    it("replies with only Claude's question when there's nothing to save", async () => {
      const messages = messageService({ profile: {}, llmResponse: updateProfile({}, "What's your date of birth?") });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        type: "agentText",
        text: "What's your date of birth?",
      });
    });

    it("logs the food and asks for the details again when a message has both", async () => {
      const llmResponse: LlmResponse = {
        text: "",
        toolCalls: [
          {
            name: "log_food_entries",
            input: { has_profile_details: true, has_unanswered_question: false, entries: [toast()] },
          },
        ],
      };
      const messages = messageService({ llmResponse });
      expect(
        await messages.service.handleIncomingMessage(incoming({ input: text("two slices of toast") })),
      ).toMatchObject({
        type: "foodLogged",
        logged: [{ foodName: "Whole-wheat toast" }],
        agentText: "I only logged the food. Please send your weight or profile details again in a separate message.",
      });
    });

    it("includes the transcript of a voice note", async () => {
      const messages = messageService({ transcript: "I'm 181", llmResponse: updateProfile({ height_cm: "181" }) });
      expect(await messages.service.handleIncomingMessage(incoming({ input: voice(voiceNote()) }))).toMatchObject({
        type: "profileUpdated",
        transcript: "I'm 181",
      });
    });

    it("saves everything in one transaction", async () => {
      const messages = messageService({ llmResponse: updateProfile({ sex: "male", weight_lb: "180" }) });
      await messages.service.handleIncomingMessage(incoming());
      expect(messages.transactionCount).toBe(1);
      expect(messages.writesOutsideTransaction).toBe(0);
    });

    it.each([
      ["is empty", {}],
      ["has an unknown value", { sex: "other" }],
    ])("asks Claude again when its update_profile call %s", async (_, input) => {
      const messages = messageService({
        earlierLlmResponses: [updateProfile(input)],
        llmResponse: updateProfile({ sex: "male" }),
      });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({ changes: { sex: "male" } });
      expect(messages.completeCalls).toHaveLength(2);
    });
  });

  describe("weigh-ins", () => {
    it("saves the weight for today's log_date, leaving the profile and targets alone", async () => {
      const messages = messageService({ llmResponse: logWeight({ lb: "182.4" }) });
      expect(await messages.service.handleIncomingMessage(incoming())).toStrictEqual({
        type: "weighInLogged",
        weightLb: 182.4,
        // From the profile's 182 lb, weighed on 1 December.
        trend: {
          weightLb: expect.closeTo(182.04),
          changeSinceLastWeekLb: expect.closeTo(0.04),
          ratePctPerWeek: undefined,
        },
        targetRatePctPerWeek: 0.25,
        agentText: "",
      });
      expect(messages.savedWeighIns).toEqual([
        { userId: 1, logDate: "2026-12-21", weightLb: 182.4, measuredAt: new Date("2026-12-21T08:00:00Z") },
      ]);
      expect(messages.savedTargets).toEqual([]);
      expect(messages.writesOutsideTransaction).toBe(0);
    });

    it.each<[string, Record<string, string>, number]>([
      ["kg", { kg: "80" }, 176.37],
      ["stone and pounds", { stone: "12", lb: "4" }, 172],
    ])("converts %s to lb", async (_, weight, weightLb) => {
      const messages = messageService({ llmResponse: logWeight(weight) });
      await messages.service.handleIncomingMessage(incoming());
      expect(messages.savedWeighIns[0]!.weightLb).toBeCloseTo(weightLb);
    });

    it("refuses a weight that's out of range", async () => {
      const messages = messageService({ llmResponse: logWeight({ lb: "18" }) });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        type: "profileUpdated",
        changes: {},
        rejections: [{ field: "weightLb", reason: "outOfRange" }],
      });
      expect(messages.savedWeighIns).toEqual([]);
    });

    it("continues setup when the weight comes before it's finished", async () => {
      const messages = messageService({ profile: { sex: "male" }, llmResponse: logWeight({ lb: "182" }) });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        type: "profileUpdated",
        changes: { weightLb: 182 },
        question: { missing: ["birthDate", "heightCm"] },
      });
      expect(messages.savedWeighIns).toHaveLength(1);
    });

    it("shows Claude the weigh-in in later exchanges, so it can be corrected", async () => {
      const messages = messageService({ llmResponse: logWeight({ lb: "184.2" }) });
      await messages.service.handleIncomingMessage(incoming({ input: text("184.2 this morning") }));
      await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2, input: text("no, 182.4") }));
      expect(messages.completeCalls[1]!.userMessage).toContain(
        "<user>\n184.2 this morning\n</user>\n<bot>\nLogged weigh-in: 184.2 lb\n</bot>",
      );
    });

    it("asks Claude again when its log_weight call has no weight", async () => {
      const messages = messageService({
        earlierLlmResponses: [logWeight({})],
        llmResponse: logWeight({ lb: "182.4" }),
      });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({ weightLb: 182.4 });
      expect(messages.completeCalls).toHaveLength(2);
    });

    it("asks Claude again when it calls another tool alongside log_weight", async () => {
      const toolCalls = [logWeight({ lb: "182.4" }), logFoodEntries(toast())].flatMap((response) => response.toolCalls);
      const messages = messageService({
        earlierLlmResponses: [{ text: "", toolCalls }],
        llmResponse: logWeight({ lb: "182.4" }),
      });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({ type: "weighInLogged" });
      expect(messages.completeCalls).toHaveLength(2);
    });
  });

  describe("questions", () => {
    it("answers with a day's entries and the targets in effect, dropping Claude's own text", async () => {
      const messages = await loggedMessages([toast({ log_date: "2026-12-21" }), cottageCheese()], [
        { ...getSummary({ nutrient: "protein" }), text: "You have 500 g left!" },
      ]);
      expect(await messages.send("how much protein do I have left?")).toStrictEqual({
        type: "questionAnswered",
        request: { topic: "day_totals", logDate: "2026-12-21", nutrient: "protein" },
        summary: {
          topic: "day_totals",
          logDate: "2026-12-21",
          nutrient: "protein",
          entries: [
            expect.objectContaining({ foodName: "Whole-wheat toast" }),
            expect.objectContaining({ foodName: "Cottage cheese 2%" }),
          ],
          targets: expect.objectContaining({ calories: expect.closeTo(2995.1, 1) }),
          missingProfileFields: [],
        },
        today: "2026-12-21",
        agentText: "",
      });
      expect(messages.completeCalls).toHaveLength(2);
      expect(messages.writesOutsideTransaction).toBe(0);
    });

    it("shows only the entries of the day asked about", async () => {
      const messages = await loggedMessages([toast({ log_date: "2026-12-20" }), cottageCheese()], [
        getSummary({ topic: "day_foods", log_date: "2026-12-20" }),
      ]);
      expect(await messages.send("what did I eat yesterday?")).toMatchObject({
        summary: { topic: "day_foods", entries: [{ foodName: "Whole-wheat toast" }] },
      });
    });

    it("shows the last 7 days, averaging the logged ones before today", async () => {
      const messages = await loggedMessages(
        [
          toast({ log_date: "2026-12-14" }),
          toast({ log_date: "2026-12-15" }),
          toast({ log_date: "2026-12-20", grams: 128 }),
          cottageCheese(),
        ],
        [getSummary({ topic: "last_7_days" })],
      );
      const reply = await messages.send("how was my week?");
      expect(reply).toMatchObject({
        summary: {
          days: [
            { logDate: "2026-12-15", total: { calories: 160 } },
            { logDate: "2026-12-16", total: undefined },
            { logDate: "2026-12-17", total: undefined },
            { logDate: "2026-12-18", total: undefined },
            { logDate: "2026-12-19", total: undefined },
            { logDate: "2026-12-20", total: { calories: 320 } },
            { logDate: "2026-12-21", total: { calories: 162 } },
          ],
          average: { dayCount: 2, nutrition: { calories: 240 } },
        },
      });
    });

    it("shows the last weigh-in with the trend", async () => {
      const messages = messageService({ llmResponse: getSummary({ topic: "weight_trend" }) });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        summary: {
          topic: "weight_trend",
          latestWeighIn: { logDate: "2026-12-01", weightLb: 182 },
          trend: { weightLb: 182 },
          targetRatePctPerWeek: 0.25,
        },
      });
      expect(messages.savedWeighIns).toEqual([]);
    });

    it("tells Claude what an earlier question showed, so a follow-up makes sense", async () => {
      const messages = await loggedMessages([toast(), cottageCheese()], [
        getSummary({ log_date: "2026-12-20", nutrient: "protein" }),
      ]);
      await messages.send("how much protein did I have yesterday?");
      await messages.send("and today?");
      expect(messages.completeCalls.at(-1)!.userMessage).toContain(
        "<bot>\nShowed the totals of 2026-12-20 (nutrient: protein)\n</bot>",
      );
    });

    it("asks the user to resend what else the message asked for", async () => {
      const messages = messageService({ llmResponse: getSummary({ has_other_requests: true }) });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        type: "questionAnswered",
        agentText: "I only handled part of that message. Please send the rest again in a separate message.",
      });
    });

    it.each([
      ["food", "log_food_entries", { has_profile_details: false, entries: [toast()] }, "foodLogged"],
      ["weight", "log_weight", { weight: [{ unit: "lb", value: "182.4" }] }, "weighInLogged"],
    ])("logs the %s and asks for the question again when a message has both", async (_, name, input, type) => {
      const llmResponse = { text: "", toolCalls: [{ name, input: { has_unanswered_question: true, ...input } }] };
      const messages = messageService({ llmResponse });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        type,
        agentText: "I didn't get to your question. Please send it again in a separate message.",
      });
    });

    it("asks Claude again when its get_summary call is malformed", async () => {
      const messages = messageService({
        earlierLlmResponses: [getSummary({ topic: "last_month" })],
        llmResponse: getSummary(),
      });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({ type: "questionAnswered" });
      expect(messages.completeCalls).toHaveLength(2);
    });
  });

  describe("timezone", () => {
    it("uses the profile's timezone for today's log_date", async () => {
      const messages = messageService({ profile: { timeZone: "Asia/Tokyo" }, defaultTimeZone: "UTC" });
      await messages.service.handleIncomingMessage(incoming({ sentAt: new Date("2026-12-21T20:00:00Z") }));
      expect(messages.completeCalls[0]!.userMessage).toContain("Today's log_date: 2026-12-22 (Tue)\n");
    });

    it("uses the default timezone until the profile has one", async () => {
      const messages = messageService({ profile: {}, defaultTimeZone: "Asia/Tokyo" });
      await messages.service.handleIncomingMessage(incoming({ sentAt: new Date("2026-12-21T20:00:00Z") }));
      expect(messages.completeCalls[0]!.userMessage).toContain("Today's log_date: 2026-12-22 (Tue)\n");
    });
  });

  describe("targets", () => {
    const { timeZone: _, ...withoutCity } = COMPLETE_PROFILE;
    const EARLIER: DatedTargets = {
      userId: 1,
      effectiveFrom: "2026-12-01",
      source: "initial",
      calories: 2500,
      proteinG: 150,
      carbsG: 300,
      fatG: 78,
    };
    const CURRENT: DatedTargets = { ...EARLIER, effectiveFrom: "2026-12-21", source: "manual", calories: 2000 };

    it("are set when setup is finished, from today in the new timezone", async () => {
      const messages = messageService({ profile: withoutCity, llmResponse: updateProfile({ timezone: "Asia/Tokyo" }) });
      // 05:00 on the 22nd in Tokyo.
      await messages.service.handleIncomingMessage(incoming({ sentAt: new Date("2026-12-21T20:00:00Z") }));
      expect(messages.savedTargets).toEqual([
        {
          userId: 1,
          effectiveFrom: "2026-12-22",
          source: "initial",
          calories: expect.closeTo(2995.1, 1),
          proteinG: expect.closeTo(145.6, 1),
          carbsG: expect.closeTo(453.4, 1),
          fatG: expect.closeTo(66.6, 1),
        },
      ]);
      expect(messages.writesOutsideTransaction).toBe(0);
    });

    it("aren't set while setup is unfinished", async () => {
      const { goal: _, ...unfinished } = COMPLETE_PROFILE;
      const messages = messageService({ profile: unfinished, llmResponse: logFoodEntries(toast()) });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({ dayTargets: [] });
      expect(messages.savedTargets).toEqual([]);
    });

    it("are set by the first food log for a profile finished before targets existed", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(toast()) });
      const first = await messages.service.handleIncomingMessage(incoming());
      const second = await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2 }));
      expect(messages.savedTargets).toHaveLength(1);
      const dayTargets = [{ logDate: "2026-12-21", calories: expect.closeTo(2995.1, 1) }];
      expect(first).toMatchObject({ dayTargets });
      expect(second).toMatchObject({ dayTargets });
      expect(messages.writesOutsideTransaction).toBe(0);
    });

    it("are the ones in effect on each day the message touches", async () => {
      const messages = messageService({
        targets: [CURRENT, EARLIER],
        llmResponse: logFoodEntries(toast(), toast({ log_date: "2026-12-20" })),
      });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        dayTargets: [
          { logDate: "2026-12-20", calories: 2500 },
          { logDate: "2026-12-21", calories: 2000 },
        ],
      });
      expect(messages.savedTargets).toEqual([]);
    });

    it("are left out for a day before the first ones", async () => {
      const messages = messageService({
        targets: [CURRENT],
        llmResponse: logFoodEntries(toast({ log_date: "2026-12-20" })),
      });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({ dayTargets: [] });
    });

    it("are recalculated for a new goal and rate, keeping the old ones", async () => {
      const messages = messageService({
        targets: [EARLIER],
        llmResponse: updateProfile({ goal: "cut", target_rate_lb: "1" }),
      });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        type: "profileUpdated",
        changes: { goal: "cut", targetRatePctPerWeek: expect.closeTo(-0.549, 3) },
        targetChange: {
          oldTargets: { calories: 2500, proteinG: 150, carbsG: 300, fatG: 78 },
          newTargets: { calories: expect.closeTo(2267.6, 1), proteinG: 182 },
        },
      });
      expect(messages.savedTargets).toEqual([
        {
          userId: 1,
          effectiveFrom: "2026-12-21",
          source: "manual",
          calories: expect.closeTo(2267.6, 1),
          proteinG: 182,
          carbsG: expect.closeTo(241.6, 1),
          fatG: expect.closeTo(63.7, 1),
        },
      ]);
      expect(messages.writesOutsideTransaction).toBe(0);
    });

    it.each<[string, Record<string, string>]>([
      ["sex", { sex: "female" }],
      ["birth date", { birth_date: "1980-03-14" }],
      ["height", { height_cm: "170" }],
      ["activity level", { activity_level: "light" }],
      ["target rate", { target_rate_percent: "0.5" }],
    ])("are recalculated for a new %s", async (_, details) => {
      const messages = messageService({ targets: [EARLIER], llmResponse: updateProfile(details) });
      expect(await messages.service.handleIncomingMessage(incoming())).toHaveProperty("targetChange");
      expect(messages.savedTargets).toMatchObject([{ source: "manual" }]);
    });

    it.each<[string, Record<string, string>]>([
      ["weight", { weight_lb: "180" }],
      ["city", { timezone: "America/Toronto" }],
      ["summary time", { daily_summary_time: "20:00" }],
      ["target rate that isn't saved", { target_rate_percent: "5" }],
    ])("stay as they are for a new %s", async (_, details) => {
      const messages = messageService({ targets: [EARLIER], llmResponse: updateProfile(details) });
      expect(await messages.service.handleIncomingMessage(incoming())).not.toHaveProperty("targetChange");
      expect(messages.savedTargets).toEqual([]);
    });

    it("use a weight given along with the new goal", async () => {
      const messages = messageService({
        targets: [EARLIER],
        llmResponse: updateProfile({ goal: "cut", weight_lb: "190" }),
      });
      await messages.service.handleIncomingMessage(incoming());
      expect(messages.savedTargets).toMatchObject([{ proteinG: 190 }]);
    });

    it("aren't stored again when the new ones are the same", async () => {
      const messages = messageService({ targets: [EARLIER], llmResponse: updateProfile({ goal: "cut" }) });
      await messages.service.handleIncomingMessage(incoming());
      const second = await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2 }));
      expect(second).not.toHaveProperty("targetChange");
      expect(messages.savedTargets).toHaveLength(1);
    });

    it("don't count as changed when setup is finished", async () => {
      const messages = messageService({ profile: withoutCity, llmResponse: updateProfile({ timezone: "Asia/Tokyo" }) });
      expect(await messages.service.handleIncomingMessage(incoming())).not.toHaveProperty("targetChange");
    });

    it("include the old ones when a profile finished before targets existed changes", async () => {
      const messages = messageService({ llmResponse: updateProfile({ goal: "cut" }) });
      expect(await messages.service.handleIncomingMessage(incoming())).toMatchObject({
        targetChange: { oldTargets: { calories: expect.closeTo(2995.1, 1) }, newTargets: { proteinG: 182 } },
      });
      expect(messages.savedTargets).toMatchObject([{ source: "manual" }, { source: "initial" }]);
    });

    it("never start before the current ones, which a move west can put in the future", async () => {
      const messages = messageService({
        targets: [{ ...EARLIER, effectiveFrom: "2026-12-22" }],
        llmResponse: updateProfile({ goal: "cut" }),
      });
      await messages.service.handleIncomingMessage(incoming());
      expect(messages.savedTargets).toMatchObject([{ effectiveFrom: "2026-12-22" }]);
    });
  });

  describe("reminder about unfinished setup", () => {
    const { goal: _, ...unfinished } = COMPLETE_PROFILE;

    it("comes with the first food log of the day only", async () => {
      const messages = messageService({ profile: unfinished, llmResponse: logFoodEntries(toast()) });
      const first = await messages.service.handleIncomingMessage(incoming());
      const second = await messages.service.handleIncomingMessage(incoming({ telegramMessageId: 2 }));
      expect(first).toMatchObject({ type: "foodLogged", missingProfileFields: ["goal"] });
      expect(second).toMatchObject({ type: "foodLogged" });
      expect(second).not.toHaveProperty("missingProfileFields");
    });

    it("doesn't come with food logged for another day", async () => {
      const messages = messageService({
        profile: unfinished,
        llmResponse: logFoodEntries(toast({ log_date: "2026-12-20" })),
      });
      expect(await messages.service.handleIncomingMessage(incoming())).not.toHaveProperty("missingProfileFields");
    });

    it("doesn't come once setup is finished", async () => {
      const messages = messageService({ llmResponse: logFoodEntries(toast()) });
      expect(await messages.service.handleIncomingMessage(incoming())).not.toHaveProperty("missingProfileFields");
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
  profile = { ...COMPLETE_PROFILE, timeZone: defaultTimeZone },
  targets = [],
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
  profile?: Profile;
  // Already stored, latest first.
  targets?: DatedTargets[];
} = {}) {
  const { weightLb, ...userProfile } = profile;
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
      return { id: 1, telegramUserId, profile: { ...userProfile } };
    },
    async updateProfile(id, changes) {
      recordWrite();
      Object.assign(userProfile, changes);
    },
  };

  const savedWeighIns: WeighIn[] = [];
  const initialWeighIns: WeighIn[] =
    weightLb === undefined ? [] : [{ userId: 1, logDate: "2026-12-01", weightLb, measuredAt: new Date(0) }];
  const weighIns: WeighInRepository = {
    async upsert(weighIn) {
      recordWrite();
      savedWeighIns.push(weighIn);
    },
    async findLatest() {
      return [...initialWeighIns, ...savedWeighIns].at(-1);
    },
    async findAll() {
      return [...initialWeighIns, ...savedWeighIns];
    },
  };

  const savedTargets: DatedTargets[] = [];
  const targetsRepository: TargetsRepository = {
    async create(created) {
      recordWrite();
      savedTargets.unshift(created);
    },
    async findAll() {
      return [...savedTargets, ...targets];
    },
  };

  const createCalls: NewMessage[] = [];
  const findRecentRepliedCalls: { userId: number; since: Date; limit: number }[] = [];
  const storedMessages: StoredMessage[] = [];
  const incomingMessages: IncomingMessageRepository = {
    async find(userId, telegramMessageId) {
      return alreadyStored
        ? { id: 1, text: undefined, reply: undefined, createdAt: new Date() }
        : undefined;
    },
    async findRecentReplied(userId, since, limit) {
      findRecentRepliedCalls.push({ userId, since, limit });
      return storedMessages
        .filter((message): message is RepliedMessage => message.text !== undefined && message.reply !== undefined)
        .reverse()
        .slice(0, limit);
    },
    async create(message) {
      recordWrite();
      createCalls.push(message);
      if (alreadyStored || storedConcurrently) return undefined;
      const stored = {
        id: storedMessages.length + 1,
        createdAt: new Date("2026-12-21T08:00:00Z"),
        reply: undefined,
        ...message,
      };
      storedMessages.push(stored);
      return stored;
    },
    async updateReply(id, reply) {
      recordWrite();
      storedMessages.find((message) => message.id === id)!.reply = reply;
    },
  };

  const foodEntryCreateCalls: NewFoodEntry[][] = [];
  const savedEntries = new Map<number, StoredFoodEntry>();
  let lastEntryId = 0;
  const foodEntries: FoodEntryRepository = {
    async create(entries) {
      recordWrite();
      foodEntryCreateCalls.push(entries);
      const created = entries.map((entry) => ({ ...entry, id: ++lastEntryId }));
      for (const entry of created) savedEntries.set(entry.id, entry);
      return created;
    },
    async find(userId, id) {
      const entry = savedEntries.get(id);
      return entry?.userId === userId ? entry : undefined;
    },
    async findByLogDates(userId, logDates) {
      return [...savedEntries.values()].filter(
        (entry) => entry.userId === userId && logDates.includes(entry.logDate),
      );
    },
    async update(entry) {
      recordWrite();
      savedEntries.set(entry.id, entry);
    },
    async delete(id) {
      recordWrite();
      savedEntries.delete(id);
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

  const repositories = { users, incomingMessages, foodEntries, weighIns, targets: targetsRepository };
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
    userProfile,
    savedWeighIns,
    savedTargets,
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

const COMPLETE_PROFILE: Profile = {
  sex: "male",
  birthDate: "1992-03-14",
  heightCm: 180,
  weightLb: 182,
  activityLevel: "moderate",
  goal: "bulk",
  targetRatePctPerWeek: 0.25,
  timeZone: "UTC",
  eodSummaryTime: "21:00",
  checkinWeekday: "sunday",
};

function updateProfile(values: Record<string, string>, question = ""): LlmResponse {
  const details = Object.entries(values).map(([field, value]) => ({ field, value }));
  return { text: "", toolCalls: [{ name: "update_profile", input: { details, question } }] };
}

function logWeight(values: Record<string, string>): LlmResponse {
  const weight = Object.entries(values).map(([unit, value]) => ({ unit, value }));
  return { text: "", toolCalls: [{ name: "log_weight", input: { has_unanswered_question: false, weight } }] };
}

function getSummary(input: Record<string, unknown> = {}): LlmResponse {
  const defaults = { has_other_requests: false, topic: "day_totals", log_date: "2026-12-21", nutrient: "all" };
  return { text: "", toolCalls: [{ name: "get_summary", input: { ...defaults, ...input } }] };
}

// A service that has logged the entries, in one message, and then gets the responses in order.
async function loggedMessages(entries: Record<string, unknown>[], responses: LlmResponse[]) {
  const messages = messageService({ earlierLlmResponses: [logFoodEntries(...entries), ...responses] });
  let telegramMessageId = 0;
  function send(message: string) {
    telegramMessageId += 1;
    return messages.service.handleIncomingMessage(incoming({ telegramMessageId, input: text(message) }));
  }
  await send(entries.map((entry) => entry.user_words).join(" and "));
  return Object.assign(messages, { send });
}

function editEntries(input: Record<string, unknown>): LlmResponse {
  const defaults = { has_other_requests: false, entries_by_id: [], entries_by_description: [] };
  return { text: "", toolCalls: [{ name: "edit_entry", input: { ...defaults, ...input } }] };
}

function deleteEntries(input: Record<string, unknown>): LlmResponse {
  const defaults = { has_other_requests: false, ids: [], entries_by_description: [] };
  return { text: "", toolCalls: [{ name: "delete_entry", input: { ...defaults, ...input } }] };
}

function described(foodName: string, overrides: Record<string, unknown> = {}) {
  return { log_date: "2026-12-21", meal_type: "any", food_name: foodName, ...overrides };
}

function logFoodEntries(...entries: Record<string, unknown>[]): LlmResponse {
  const input = { has_profile_details: false, has_unanswered_question: false, entries };
  return { text: "", toolCalls: [{ name: "log_food_entries", input }] };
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
