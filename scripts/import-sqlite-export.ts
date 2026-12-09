import "dotenv/config";

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function records(value: unknown, name: string): JsonRecord[] {
  if (!Array.isArray(value) || !value.every(isRecord)) {
    throw new Error(`Backup is missing a valid ${name} array.`);
  }
  return value;
}

function stringField(row: JsonRecord, field: string): string {
  const value = row[field];
  if (typeof value !== "string") {
    throw new Error(`Backup field ${field} must be a string.`);
  }
  return value;
}

function nullableStringField(row: JsonRecord, field: string): string | null {
  const value = row[field];
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new Error(`Backup field ${field} must be a string or null.`);
  }
  return value;
}

function numberField(row: JsonRecord, field: string): number {
  const value = row[field];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Backup field ${field} must be a finite number.`);
  }
  return value;
}

function nullableNumberField(row: JsonRecord, field: string): number | null {
  const value = row[field];
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Backup field ${field} must be a number or null.`);
  }
  return value;
}

function booleanField(row: JsonRecord, field: string): boolean {
  const value = row[field];
  if (typeof value !== "boolean") {
    throw new Error(`Backup field ${field} must be a boolean.`);
  }
  return value;
}

function dateField(row: JsonRecord, field: string): Date {
  const value = stringField(row, field);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Backup field ${field} is not a valid date.`);
  }
  return date;
}

function nullableDateField(row: JsonRecord, field: string): Date | null {
  const value = row[field];
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") {
    throw new Error(`Backup field ${field} must be a date string or null.`);
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Backup field ${field} is not a valid date.`);
  }
  return date;
}

function commentsInParentFirstOrder(rows: JsonRecord[]): JsonRecord[] {
  const rowsById = new Map<string, JsonRecord>();
  for (const row of rows) {
    const id = stringField(row, "id");
    if (rowsById.has(id)) throw new Error("Backup contains duplicate comment IDs.");
    rowsById.set(id, row);
  }

  const state = new Map<string, "visiting" | "visited">();
  const ordered: JsonRecord[] = [];

  function visit(row: JsonRecord): void {
    const id = stringField(row, "id");
    const currentState = state.get(id);
    if (currentState === "visited") return;
    if (currentState === "visiting") {
      throw new Error("Backup contains a cycle in comment replies.");
    }

    state.set(id, "visiting");
    const parentId = nullableStringField(row, "parentId");
    if (parentId) {
      const parent = rowsById.get(parentId);
      if (!parent) throw new Error(`Backup is missing parent comment ${parentId}.`);
      visit(parent);
    }
    state.set(id, "visited");
    ordered.push(row);
  }

  for (const row of rows) visit(row);
  return ordered;
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  const directUrl = process.env.DIRECT_URL;
  if (!databaseUrl?.startsWith("postgres://") && !databaseUrl?.startsWith("postgresql://")) {
    throw new Error("DATABASE_URL must point to the Supabase PostgreSQL database.");
  }
  if (!directUrl?.startsWith("postgres://") && !directUrl?.startsWith("postgresql://")) {
    throw new Error("DIRECT_URL must point to the Supabase session pooler.");
  }

  const backupPath = resolve(
    process.argv[2] ?? "backups/sqlite-export-before-postgres-20261209.json"
  );
  const backup = JSON.parse(readFileSync(backupPath, "utf8")) as unknown;
  if (!isRecord(backup) || !isRecord(backup.data)) {
    throw new Error("The SQLite export file has an invalid format.");
  }
  const data = backup.data;

  const trips = records(data.trips, "trips").map(
    (row): Prisma.TripCreateManyInput => ({
      id: stringField(row, "id"),
      name: stringField(row, "name"),
      destination: nullableStringField(row, "destination"),
      startDate: nullableDateField(row, "startDate"),
      endDate: nullableDateField(row, "endDate"),
      baseCurrency: stringField(row, "baseCurrency"),
      budgetLimit: nullableNumberField(row, "budgetLimit"),
      createdBy: stringField(row, "createdBy"),
      createdAt: dateField(row, "createdAt"),
      updatedAt: dateField(row, "updatedAt"),
    })
  );
  const tripParticipants = records(data.tripParticipants, "tripParticipants").map(
    (row): Prisma.TripParticipantCreateManyInput => ({
      id: stringField(row, "id"),
      tripId: stringField(row, "tripId"),
      userId: stringField(row, "userId"),
      email: nullableStringField(row, "email"),
      name: nullableStringField(row, "name"),
      role: stringField(row, "role"),
      status: stringField(row, "status"),
      joinedAt: dateField(row, "joinedAt"),
    })
  );
  const expenses = records(data.expenses, "expenses").map(
    (row): Prisma.ExpenseCreateManyInput => ({
      id: stringField(row, "id"),
      tripId: stringField(row, "tripId"),
      description: stringField(row, "description"),
      amount: numberField(row, "amount"),
      currency: stringField(row, "currency"),
      date: dateField(row, "date"),
      category: nullableStringField(row, "category"),
      paidByUserId: stringField(row, "paidByUserId"),
      splitType: stringField(row, "splitType"),
      status: stringField(row, "status"),
      notes: nullableStringField(row, "notes"),
      receiptUrl: nullableStringField(row, "receiptUrl"),
      createdAt: dateField(row, "createdAt"),
      updatedAt: dateField(row, "updatedAt"),
    })
  );
  const expenseSplits = records(data.expenseSplits, "expenseSplits").map(
    (row): Prisma.ExpenseSplitCreateManyInput => ({
      id: stringField(row, "id"),
      expenseId: stringField(row, "expenseId"),
      userId: stringField(row, "userId"),
      amount: numberField(row, "amount"),
      isPaid: booleanField(row, "isPaid"),
    })
  );
  const savedTrips = records(data.savedTrips, "savedTrips").map(
    (row): Prisma.SavedTripCreateManyInput => ({
      id: stringField(row, "id"),
      userId: stringField(row, "userId"),
      title: stringField(row, "title"),
      destination: stringField(row, "destination"),
      thumbnailUrl: nullableStringField(row, "thumbnailUrl"),
      plannerState: stringField(row, "plannerState"),
      chatHistory: stringField(row, "chatHistory"),
      transportation: nullableStringField(row, "transportation"),
      accommodation: nullableStringField(row, "accommodation"),
      safetyAlert: nullableStringField(row, "safetyAlert"),
      thingsToKnow: nullableStringField(row, "thingsToKnow"),
      createdAt: dateField(row, "createdAt"),
      updatedAt: dateField(row, "updatedAt"),
    })
  );
  const communityTrips = records(data.communityTrips, "communityTrips").map(
    (row): Prisma.CommunityTripCreateManyInput => ({
      id: stringField(row, "id"),
      userId: stringField(row, "userId"),
      userName: stringField(row, "userName"),
      userAvatar: nullableStringField(row, "userAvatar"),
      title: stringField(row, "title"),
      destination: stringField(row, "destination"),
      thumbnailUrl: stringField(row, "thumbnailUrl"),
      duration: stringField(row, "duration"),
      rating: numberField(row, "rating"),
      description: nullableStringField(row, "description"),
      plannerState: stringField(row, "plannerState"),
      highlights: stringField(row, "highlights"),
      dayGuides: nullableStringField(row, "dayGuides"),
      viewCount: numberField(row, "viewCount"),
      importCount: numberField(row, "importCount"),
      commentCount: numberField(row, "commentCount"),
      likeCount: numberField(row, "likeCount"),
      originalTripId: nullableStringField(row, "originalTripId"),
      sourceType: nullableStringField(row, "sourceType"),
      isPublished: booleanField(row, "isPublished"),
      createdAt: dateField(row, "createdAt"),
      updatedAt: dateField(row, "updatedAt"),
    })
  );
  const comments = commentsInParentFirstOrder(records(data.comments, "comments")).map(
    (row): Prisma.CommentCreateManyInput => ({
      id: stringField(row, "id"),
      tripId: stringField(row, "tripId"),
      userId: stringField(row, "userId"),
      userName: stringField(row, "userName"),
      userAvatar: nullableStringField(row, "userAvatar"),
      content: stringField(row, "content"),
      parentId: nullableStringField(row, "parentId"),
      createdAt: dateField(row, "createdAt"),
      updatedAt: dateField(row, "updatedAt"),
    })
  );
  const commentLikes = records(data.commentLikes, "commentLikes").map(
    (row): Prisma.CommentLikeCreateManyInput => ({
      id: stringField(row, "id"),
      commentId: stringField(row, "commentId"),
      userId: stringField(row, "userId"),
      createdAt: dateField(row, "createdAt"),
    })
  );
  const likes = records(data.likes, "likes").map(
    (row): Prisma.LikeCreateManyInput => ({
      id: stringField(row, "id"),
      tripId: stringField(row, "tripId"),
      userId: stringField(row, "userId"),
      createdAt: dateField(row, "createdAt"),
    })
  );
  const ugcSignals = records(data.ugcSignals, "ugcSignals").map(
    (row): Prisma.UGCSignalCreateManyInput => ({
      id: stringField(row, "id"),
      tripId: stringField(row, "tripId"),
      signalType: stringField(row, "signalType"),
      category: stringField(row, "category"),
      title: stringField(row, "title"),
      content: stringField(row, "content"),
      actionable: nullableStringField(row, "actionable"),
      confidence: numberField(row, "confidence"),
      commentCount: numberField(row, "commentCount"),
      commentIds: stringField(row, "commentIds"),
      actionabilityScore: numberField(row, "actionabilityScore"),
      qualityTier: stringField(row, "qualityTier"),
      priority: stringField(row, "priority"),
      impactArea: nullableStringField(row, "impactArea"),
      isActive: booleanField(row, "isActive"),
      reviewedBy: nullableStringField(row, "reviewedBy"),
      createdAt: dateField(row, "createdAt"),
      updatedAt: dateField(row, "updatedAt"),
    })
  );

  const prisma = new PrismaClient({
    datasources: { db: { url: directUrl } },
  });

  try {
    const importedCounts = await prisma.$transaction(
      async (tx) => {
        const existingCounts = await Promise.all([
          tx.trip.count(),
          tx.tripParticipant.count(),
          tx.expense.count(),
          tx.expenseSplit.count(),
          tx.savedTrip.count(),
          tx.communityTrip.count(),
          tx.comment.count(),
          tx.commentLike.count(),
          tx.like.count(),
          tx.uGCSignal.count(),
        ]);
        if (existingCounts.some((count) => count > 0)) {
          throw new Error(
            "The PostgreSQL tables are not empty. Import stopped to avoid overwriting data."
          );
        }

        if (trips.length) await tx.trip.createMany({ data: trips });
        if (tripParticipants.length) {
          await tx.tripParticipant.createMany({ data: tripParticipants });
        }
        if (expenses.length) await tx.expense.createMany({ data: expenses });
        if (expenseSplits.length) {
          await tx.expenseSplit.createMany({ data: expenseSplits });
        }
        if (savedTrips.length) await tx.savedTrip.createMany({ data: savedTrips });
        if (communityTrips.length) {
          await tx.communityTrip.createMany({ data: communityTrips });
        }
        if (comments.length) await tx.comment.createMany({ data: comments });
        if (commentLikes.length) {
          await tx.commentLike.createMany({ data: commentLikes });
        }
        if (likes.length) await tx.like.createMany({ data: likes });
        if (ugcSignals.length) await tx.uGCSignal.createMany({ data: ugcSignals });

        const finalCounts = await Promise.all([
          tx.trip.count(),
          tx.tripParticipant.count(),
          tx.expense.count(),
          tx.expenseSplit.count(),
          tx.savedTrip.count(),
          tx.communityTrip.count(),
          tx.comment.count(),
          tx.commentLike.count(),
          tx.like.count(),
          tx.uGCSignal.count(),
        ]);
        const expectedCounts = [
          trips.length,
          tripParticipants.length,
          expenses.length,
          expenseSplits.length,
          savedTrips.length,
          communityTrips.length,
          comments.length,
          commentLikes.length,
          likes.length,
          ugcSignals.length,
        ];
        if (finalCounts.some((count, index) => count !== expectedCounts[index])) {
          throw new Error("Imported row counts did not match the SQLite export.");
        }
        return finalCounts;
      },
      { maxWait: 10_000, timeout: 60_000 }
    );

    console.log("SQLite data imported and row counts verified:");
    for (const [index, name] of [
      "Trip",
      "TripParticipant",
      "Expense",
      "ExpenseSplit",
      "SavedTrip",
      "CommunityTrip",
      "Comment",
      "CommentLike",
      "Like",
      "UGCSignal",
    ].entries()) {
      console.log(`${name}: ${importedCounts[index]}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "SQLite data import failed.");
  process.exitCode = 1;
});
