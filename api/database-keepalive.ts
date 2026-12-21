import { handleSchedule } from "@vercel/schedules";
import { ping } from "./_lib/databaseKeepalivePing";

export const POST = handleSchedule(ping);
