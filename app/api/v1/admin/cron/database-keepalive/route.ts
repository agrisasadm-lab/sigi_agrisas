import { handleSchedule } from "@vercel/schedules";
import { ping } from "./ping";

export const POST = handleSchedule(ping);
