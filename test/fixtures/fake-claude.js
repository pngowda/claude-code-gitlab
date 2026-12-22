// Stand-in for the Claude CLI: echoes argv and stdin as stream-json, exits with FAKE_EXIT_CODE.
let input = "";
process.stdin.on("data", (chunk) => (input += chunk));
process.stdin.on("end", () => {
  const args = process.argv.slice(2);
  console.log(JSON.stringify({ type: "system", args }));
  console.log("not json output");
  console.log(
    JSON.stringify({
      type: "assistant",
      message: {
        content: [{ type: "text", text: `prompt was: ${input.trim()}` }],
      },
    }),
  );
  console.log(
    JSON.stringify({
      type: "result",
      result: `done (${process.env.FAKE_MARKER ?? "no marker"})`,
      total_cost_usd: 0.01,
      duration_ms: 10,
    }),
  );
  process.exit(Number(process.env.FAKE_EXIT_CODE ?? 0));
});
