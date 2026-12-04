- After making any change to source code, run:

  ```bash
  pnpm run verify
  ```

- Never assume verification succeeds. Always report the actual result of the run.
- If `pnpm run verify` fails, fix the problem and run it again until it passes.
- Skip this only when the user explicitly instructs you to.
- Always generate automated tests before feature creation or modification (if possible - and not created before code generation). Always provide a reason why tests are needed or not needed.
