import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./api", () => ({
  listVaults: vi.fn(async () => []),
  createVault: vi.fn(),
  openVault: vi.fn(),
  closeVault: vi.fn(async () => {}),
  saveVault: vi.fn(async () => {}),
  setPassword: vi.fn(),
  renameVault: vi.fn(),
  deleteVault: vi.fn(async () => {}),
  restoreBackup: vi.fn(),
}));

import * as api from "./api";
import { useStore, WRONG_PASSWORD } from "./store";
import type { Vault, VaultEntry } from "./types";

const initial = useStore.getState();
const entry = (over: Partial<VaultEntry> = {}): VaultEntry => ({
  id: "a",
  name: "Work",
  protected: true,
  created: 0,
  damaged: false,
  ...over,
});
const empty = (): Vault => ({ folders: [], notes: [] });

beforeEach(() => {
  vi.clearAllMocks();
  useStore.setState(initial, true);
});

describe("boot", () => {
  it("lists the vaults and lands on the home screen", async () => {
    vi.mocked(api.listVaults).mockResolvedValueOnce([entry()]);
    await useStore.getState().boot();
    expect(useStore.getState().status).toBe("home");
    expect(useStore.getState().vaults).toHaveLength(1);
  });
});

describe("openVault", () => {
  it("opens and remembers which vault is current", async () => {
    vi.mocked(api.openVault).mockResolvedValueOnce(empty());
    await useStore.getState().openVault(entry(), "pw");
    expect(api.openVault).toHaveBeenCalledWith("a", "pw");
    expect(useStore.getState().status).toBe("open");
    expect(useStore.getState().current?.id).toBe("a");
  });

  it("stays home and rethrows on a wrong password", async () => {
    vi.mocked(api.openVault).mockRejectedValueOnce(WRONG_PASSWORD);
    await expect(useStore.getState().openVault(entry(), "x")).rejects.toBe(WRONG_PASSWORD);
    expect(useStore.getState().status).toBe("home");
    expect(useStore.getState().current).toBeNull();
  });

  it("routes an unreadable vault to recovery, remembering which one", async () => {
    vi.mocked(api.openVault).mockRejectedValueOnce("the file is incomplete");
    await expect(useStore.getState().openVault(entry(), "pw")).rejects.toBeTruthy();
    expect(useStore.getState().status).toBe("corrupt");
    expect(useStore.getState().current?.id).toBe("a");
  });

  it("saves pending changes of the previous vault before switching", async () => {
    vi.mocked(api.openVault).mockResolvedValueOnce(empty());
    await useStore.getState().openVault(entry(), "pw");
    useStore.getState().createNote("note");

    vi.mocked(api.openVault).mockResolvedValueOnce(empty());
    await useStore.getState().openVault(entry({ id: "b", protected: false }), null);

    const saved = vi.mocked(api.saveVault).mock.invocationCallOrder[0];
    const closed = vi.mocked(api.closeVault).mock.invocationCallOrder.at(-1)!;
    const opened = vi.mocked(api.openVault).mock.invocationCallOrder[1];
    expect(saved).toBeLessThan(closed);
    expect(closed).toBeLessThan(opened);
    expect(useStore.getState().current?.id).toBe("b");
    expect(useStore.getState().vault.notes).toEqual([]);
  });
});

describe("closeVault", () => {
  it("clears the open vault and returns home", async () => {
    vi.mocked(api.openVault).mockResolvedValueOnce(empty());
    await useStore.getState().openVault(entry(), "pw");
    useStore.getState().createNote("note");
    await useStore.getState().closeVault();

    const s = useStore.getState();
    expect(s.status).toBe("home");
    expect(s.current).toBeNull();
    expect(s.vault.notes).toEqual([]);
    expect(s.selectedNote).toBeNull();
  });

  it("refuses to close when unsaved changes cannot be saved", async () => {
    vi.mocked(api.openVault).mockResolvedValueOnce(empty());
    await useStore.getState().openVault(entry(), "pw");
    useStore.getState().createNote("note");
    vi.mocked(api.saveVault).mockRejectedValueOnce("disk full");

    await expect(useStore.getState().closeVault()).rejects.toBeTruthy();
    expect(useStore.getState().status).toBe("open");
    expect(useStore.getState().vault.notes).toHaveLength(1);
  });
});

describe("createVault", () => {
  it("opens the new vault", async () => {
    const created = entry({ id: "n", name: "New", protected: false });
    vi.mocked(api.createVault).mockResolvedValueOnce({ entry: created, vault: empty() });
    await useStore.getState().createVault("New", null);
    expect(api.createVault).toHaveBeenCalledWith("New", null);
    expect(useStore.getState().status).toBe("open");
    expect(useStore.getState().current).toEqual(created);
  });
});

describe("setPassword", () => {
  it("updates the current entry", async () => {
    vi.mocked(api.openVault).mockResolvedValueOnce(empty());
    await useStore.getState().openVault(entry({ protected: false }), null);
    vi.mocked(api.setPassword).mockResolvedValueOnce(entry({ protected: true }));
    await useStore.getState().setPassword(null, "long password");
    expect(useStore.getState().current?.protected).toBe(true);
  });
});

describe("deleteVault", () => {
  it("drops the vault from the list", async () => {
    useStore.setState({ status: "home", vaults: [entry()] });
    vi.mocked(api.listVaults).mockResolvedValueOnce([]);
    await useStore.getState().deleteVault("a");
    expect(api.deleteVault).toHaveBeenCalledWith("a");
    expect(useStore.getState().vaults).toEqual([]);
  });
});
