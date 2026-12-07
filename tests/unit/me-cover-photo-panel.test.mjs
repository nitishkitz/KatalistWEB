import "../support/dom-test-setup.mjs";
import assert from "node:assert/strict";
import { test, mock, afterEach } from "node:test";
import { createElement as h } from "react";
import { act } from "react";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/**
 * Me → Change cover: upload a cover photo, replace or remove it, and
 * picking a preset theme goes back to the theme (clears the photo), as on
 * mobile. Heavy dependencies are mocked at their module boundary, as in
 * me-preferences-and-avatar.test.mjs.
 */
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.HTMLFormElement = window.HTMLFormElement;
globalThis.Element ??= window.Element;
globalThis.Node ??= window.Node;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

mock.module("@tanstack/react-router", {
  namedExports: { createFileRoute: () => (opts) => opts, useNavigate: () => () => {} },
});
mock.module("@/components/layout/AppShell", {
  namedExports: { AppShell: (props) => h("div", null, props.children) },
});
mock.module("@/hooks/useSession", {
  namedExports: { getStoredDemoSession: () => null, useSession: () => ({ user: { id: "profile-1", email: "person@example.com" }, signOut: async () => {} }) },
});
mock.module("@/features/context/use-app-context", { namedExports: { useAppContext: () => ({ context: "work" }) } });
mock.module("@/features/people/directory", { namedExports: { useAvatarUrl: () => null, matchAvatarByName: () => null } });
mock.module("@/features/doorman/use-doorman", { namedExports: { isDoormanEnabled: () => false } });
mock.module("@/features/push/push-registration", {
  namedExports: { sendTestPush: async () => ({ ok: true }), getPushPermissionState: () => "default", registerPushForUser: async () => ({ ok: true }) },
});
mock.module("@/features/me/SolvedThingsDialog", { namedExports: { SolvedThingsDialog: () => null } });
mock.module("@/features/me/use-trophy", {
  namedExports: { useTrophy: () => ({ stats: { sorted: 0, caught: 0, streak: 0, weekly: 0, achievement: null, shredded: [] }, restore: async () => {}, readState: "ready", retry: () => {} }) },
});
const updateProfileCalls = [];
mock.module("@/features/me/use-profile", {
  namedExports: {
    useProfile: () => ({ data: { display_name: "Test User", occupation: "", cover_theme: "iris" }, isLoading: false }),
    useUploadAvatar: () => ({ mutate: () => {} }),
    useUpdateProfile: () => ({ mutate: (payload, opts) => { updateProfileCalls.push(payload); opts.onSuccess(); } }),
  },
});

let coverPhoto = null;
const uploadCalls = [];
let removeCalls = 0;
mock.module("@/features/me/use-profile-cover", {
  namedExports: {
    coverFileProblem: (file) => (file.type === "image/gif" ? "Choose a JPEG, PNG or WebP image." : null),
    useProfileCover: () => ({ data: coverPhoto }),
    useUploadCover: () => ({ isPending: false, mutate: (file, opts) => { uploadCalls.push(file); opts?.onSuccess?.(); } }),
    useRemoveCover: () => ({ isPending: false, mutate: (_v, opts) => { removeCalls += 1; opts?.onSuccess?.(); } }),
  },
});

const { Route } = await import("@/routes/me");
const MePage = Route.component;

async function openCoverPopover() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  await act(async () => { render(h(QueryClientProvider, { client: qc }, h(MePage))); });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Change cover" })); });
}

afterEach(() => {
  cleanup();
  coverPhoto = null;
  uploadCalls.length = 0;
  updateProfileCalls.length = 0;
  removeCalls = 0;
});

test("Upload photo sends the chosen image", async () => {
  await openCoverPopover();
  assert.ok(screen.getByRole("button", { name: "Upload photo" }));
  assert.equal(screen.queryByRole("button", { name: "Remove photo" }), null, "nothing to remove without a photo");
  const input = screen.getByLabelText("Choose cover photo");
  const file = new File(["x"], "beach.jpg", { type: "image/jpeg" });
  await act(async () => {
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    fireEvent.change(input);
  });
  assert.deepEqual(uploadCalls, [file]);
});

test("a file that cannot be a cover is refused before upload", async () => {
  await openCoverPopover();
  const input = screen.getByLabelText("Choose cover photo");
  await act(async () => {
    Object.defineProperty(input, "files", { value: [new File(["x"], "a.gif", { type: "image/gif" })], configurable: true });
    fireEvent.change(input);
  });
  assert.equal(uploadCalls.length, 0);
});

test("with a photo the banner shows it, and Remove photo clears it", async () => {
  coverPhoto = "https://cdn.example/profile-covers/profile-1/cover.jpg?v=1";
  await openCoverPopover();
  assert.ok(document.querySelector(`img[src="${coverPhoto}"]`), "the banner shows the photo");
  assert.ok(screen.getByRole("button", { name: "Replace photo" }));
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove photo" })); });
  assert.equal(removeCalls, 1);
});

test("picking a theme while a photo is set goes back to the theme", async () => {
  coverPhoto = "https://cdn.example/profile-covers/profile-1/cover.jpg?v=1";
  await openCoverPopover();
  const dusk = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Cosmic Dusk");
  assert.ok(dusk, "the Cosmic Dusk theme tile exists");
  await act(async () => { fireEvent.click(dusk); });
  assert.deepEqual(updateProfileCalls, [{ cover_theme: "dusk" }]);
  assert.equal(removeCalls, 1, "the photo is cleared so the theme shows");
});

test("picking a theme without a photo only saves the theme", async () => {
  await openCoverPopover();
  const dusk = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Cosmic Dusk");
  await act(async () => { fireEvent.click(dusk); });
  assert.equal(removeCalls, 0);
});
