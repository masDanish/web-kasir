"use server";

import type { Result } from "@/components/action-form";
import { runSimple } from "@/lib/simple-master";

export async function submit(_prev: Result, form: FormData): Promise<Result> {
  return runSimple("category", form);
}