/**
 * -------------------------------------------------------
 * Duplicate Relation Services
 * -------------------------------------------------------
 *
 * Barrel exports for all relation merge services.
 *
 * Importing modules only need:
 *
 * import {
 *   mergeLeadNotes,
 *   mergeLeadActivities,
 *   ...
 * } from "./relation";
 *
 * instead of importing every file individually.
 * -------------------------------------------------------
 */

export * from "./types";

export * from "./leadNote.service";

export * from "./leadActivity.service";

export * from "./organizationActivity.service";

export * from "./statusHistory.service";

export * from "./assignment.service";

export * from "./task.service";

export * from "./meeting.service";

export * from "./email.service";

export * from "./deal.service";

export * from "./whatsapp.service";

export * from "./tag.service";