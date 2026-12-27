import { test, expect } from "@playwright/test";

const plugin = (f: string) => import(new URL(`../../plugins/obsidian/${f}`, import.meta.url).href);

test("External Files: home comes from the open vault's path, not the vault opened last", async () => {
  const { homeFromVaults } = await plugin("external-files/main.js");
  const vaults = [
    { name: "shared", path: "C:\\Users\\Public\\Documents\\shared-vault" },
    { name: "notes", path: "C:\\Users\\alice\\Notes" },
  ];
  expect(homeFromVaults({ current: "C:\\Users\\alice\\Notes", vaults })).toBe("C:/Users/alice");
  expect(homeFromVaults({ current: "\\\\?\\C:\\Users\\alice\\Notes", vaults: [] }), "a canonical path").toBe("C:/Users/alice");
  expect(homeFromVaults({ current: "/home/u/vault", vaults })).toBe("/home/u");
  // the open vault outside any home: the list's first vault that is in one
  expect(homeFromVaults({ current: "D:/vaults/work", vaults })).toBe("C:/Users/Public");
  expect(homeFromVaults({ current: "D:/vaults/work", vaults: [] })).toBe("");
});
