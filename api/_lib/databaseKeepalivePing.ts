import { ScheduleMetadata } from "@vercel/schedules";
import { prisma } from "@/shared/infrastructure/prisma/client";

export async function ping(metadata: ScheduleMetadata): Promise<void> {
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch (error) {
    console.error(`database-keepalive ping FAILED · execution ${metadata.executionId} · scheduledAt ${metadata.scheduledAt.toISOString()}`, error);
    throw error;
  }
  console.log(`database-keepalive ping OK · execution ${metadata.executionId} · scheduledAt ${metadata.scheduledAt.toISOString()}`);
}
