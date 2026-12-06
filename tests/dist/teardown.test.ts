import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { isProcessGroupAlive, postsDir, runBuild, stopProcessGroup } from "./helpers.ts";

describe("child process teardown", { timeout: 60_000 }, () => {
  it("stops a process group whose leader already exited, escalating to SIGKILL", async () => {
    const leader = spawn("/bin/sh", ["-c", '(trap "" TERM; sleep 30) & exit 0'], { detached: true, stdio: "ignore" });
    const pgid = leader.pid;
    assert.ok(pgid);
    await once(leader, "exit");
    assert.equal(isProcessGroupAlive(pgid), true, "descendant outlives the leader");
    await stopProcessGroup(pgid, 500);
    assert.equal(isProcessGroupAlive(pgid), false);
  });

  it(
    "reports a group of only unreaped zombies as stopped",
    { skip: process.platform !== "darwin" && "only macOS kill() rejects zombie-only groups with EPERM" },
    async () => {
      const parent = spawn(
        "perl",
        [
          "-e",
          '$| = 1; defined(my $p = fork) or die; if (!$p) { setpgrp(0, 0) or die; print "$$\\n"; exit 0 } sleep 30',
        ],
        {
          stdio: ["ignore", "pipe", "ignore"],
        },
      );
      try {
        const [chunk]: unknown[] = await once(parent.stdout, "data");
        const pgid = Number(String(chunk).trim());
        assert.ok(pgid > 0);
        await new Promise((resolve) => setTimeout(resolve, 200));
        await stopProcessGroup(pgid, 500, 1_000);
      } finally {
        parent.kill("SIGKILL");
      }
    },
  );

  it("reaps a timed-out build before rejecting", async () => {
    const error: unknown = await runBuild(postsDir, join(tmpdir(), "shuymn-timeout-unbuilt"), 1).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    assert.ok(error instanceof Error);
    const pgid = Number(/process group (\d+)/.exec(error.message)?.[1]);
    assert.ok(pgid > 0, error.message);
    assert.equal(isProcessGroupAlive(pgid), false);
  });
});
