import { Meta, MetaError } from "../../src/meta";
export default {
  async fetch() {
    let negativeControl = "not_reproduced";
    const broken = { native: fetch };
    try {
      await broken.native(
        "https://graph.threads.com/v1.0/me?fields=id,username",
      );
    } catch (e) {
      if (e instanceof Error && e.message.includes("Illegal invocation"))
        negativeControl = "illegal_invocation";
    }
    // Deliberately unauthenticated: expect Meta HTTP400, not a real account or successful OAuth.
    let fixedHttp: number | null = null;
    const diagnostics: unknown[] = [];
    try {
      await new Meta("", "none", fetch, async (...args) => {
        diagnostics.push(args);
      }).me();
    } catch (e) {
      if (e instanceof MetaError) fixedHttp = e.status;
    }
    return Response.json({
      negativeControl,
      fixedHttp,
      diagnostics,
      realAccountVerified: false,
    });
  },
};
