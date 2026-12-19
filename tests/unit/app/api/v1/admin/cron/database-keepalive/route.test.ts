import type { ScheduleMetadata } from "@vercel/schedules";

const queryRawMock = jest.fn();
jest.mock("@/shared/infrastructure/prisma/client", () => ({
  prisma: { $queryRaw: (...args: unknown[]) => queryRawMock(...args) },
}));

import { ping } from "../../../../../../../../app/api/v1/admin/cron/database-keepalive/ping";

const metadata: ScheduleMetadata = {
  scheduleId: "sched-1",
  executionId: "exec-1",
  name: "database-keepalive",
  namespace: "default",
  scheduledAt: new Date("2026-12-18T08:00:00.000Z"),
  source: "static",
  expression: "0 8 * * *",
};

describe("database-keepalive ping", () => {
  beforeEach(() => {
    queryRawMock.mockReset();
  });

  it("corre SELECT 1 y no lanza cuando la query responde bien", async () => {
    queryRawMock.mockResolvedValue([{ "?column?": 1 }]);

    await expect(ping(metadata)).resolves.toBeUndefined();

    expect(queryRawMock).toHaveBeenCalledTimes(1);
  });

  it("propaga el error sin reintentar cuando la query falla", async () => {
    queryRawMock.mockRejectedValue(new Error("connection refused"));

    await expect(ping(metadata)).rejects.toThrow("connection refused");

    expect(queryRawMock).toHaveBeenCalledTimes(1);
  });

  it("no importa ningún módulo de negocio (src/modules/*)", () => {
    const fs = require("fs");
    const path = require("path");
    const pingSource = fs.readFileSync(
      path.resolve(__dirname, "../../../../../../../../app/api/v1/admin/cron/database-keepalive/ping.ts"),
      "utf-8"
    );
    const routeSource = fs.readFileSync(
      path.resolve(__dirname, "../../../../../../../../app/api/v1/admin/cron/database-keepalive/route.ts"),
      "utf-8"
    );

    expect(pingSource).not.toMatch(/@\/modules\//);
    expect(routeSource).not.toMatch(/@\/modules\//);
  });
});
