import { ScheduleMetadata } from "@vercel/schedules";
import { prisma } from "@/shared/infrastructure/prisma/client";

export async function ping(metadata: ScheduleMetadata): Promise<void> {
  await prisma.$queryRaw`SELECT 1`;
  console.log(`database-keepalive ping OK · execution ${metadata.executionId} · scheduledAt ${metadata.scheduledAt.toISOString()}`);
}
