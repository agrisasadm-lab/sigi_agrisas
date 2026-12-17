import bcrypt from "bcryptjs";
import { BcryptPasswordHasher } from "@/modules/auth/infrastructure/services/BcryptPasswordHasher";

describe("BcryptPasswordHasher", () => {
  const hasher = new BcryptPasswordHasher();
  const PASSWORD = "correctpass123";

  it("hash() produces a hash with cost factor 8", async () => {
    const hash = await hasher.hash(PASSWORD);
    expect(bcrypt.getRounds(hash)).toBe(8);
  });

  it("compare() validates correctly against a cost-8 hash", async () => {
    const hash = bcrypt.hashSync(PASSWORD, 8);
    await expect(hasher.compare(PASSWORD, hash)).resolves.toBe(true);
    await expect(hasher.compare("wrong", hash)).resolves.toBe(false);
  });

  it("compare() validates correctly against a legacy cost-10 hash", async () => {
    const hash = bcrypt.hashSync(PASSWORD, 10);
    await expect(hasher.compare(PASSWORD, hash)).resolves.toBe(true);
    await expect(hasher.compare("wrong", hash)).resolves.toBe(false);
  });

  it("needsRehash() is true for a legacy cost-10 hash", () => {
    const hash = bcrypt.hashSync(PASSWORD, 10);
    expect(hasher.needsRehash(hash)).toBe(true);
  });

  it("needsRehash() is false for a current cost-8 hash", () => {
    const hash = bcrypt.hashSync(PASSWORD, 8);
    expect(hasher.needsRehash(hash)).toBe(false);
  });
});
