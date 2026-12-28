"use server";
import { act } from "./_run";
import * as svc from "@/lib/services/complaints";

const REVALIDATE_PATHS = ["/me/complaints", "/complaints"];

export async function fileComplaintAction(subject: string, description: string) {
  return act(
    "self.request",
    async (ctx) => {
      await svc.fileComplaint(ctx, { subject, description });
      return { message: "Complaint filed." };
    },
    REVALIDATE_PATHS,
  );
}

export async function addNoteAction(complaintId: string, body: string) {
  return act(
    "complaint.manage",
    async (ctx) => {
      await svc.addNote(ctx, complaintId, body);
      return { message: "Note added." };
    },
    REVALIDATE_PATHS,
  );
}

/** No single top-level permission here — staff OR the complaint's own member may escalate; the
 * real authorization + ownership check happens inside escalateComplaint itself. */
export async function escalateComplaintAction(complaintId: string, note: string) {
  return act(
    undefined,
    async (ctx) => {
      await svc.escalateComplaint(ctx, complaintId, note);
      return { message: "Complaint escalated." };
    },
    REVALIDATE_PATHS,
  );
}

export async function resolveComplaintAction(complaintId: string, note: string) {
  return act(
    "complaint.manage",
    async (ctx) => {
      await svc.resolveComplaint(ctx, complaintId, note);
      return { message: "Complaint resolved." };
    },
    REVALIDATE_PATHS,
  );
}
