import { experimental_defineHostEntry } from "@get-bb/plugin-sdk/host";
import { readSwarmBoard, readSwarmScreenshot, readSwarmSummary } from "./swarm-board.js";
import { swarmHostContract } from "./swarm-contract.js";

export default experimental_defineHostEntry({
  contract: swarmHostContract,
  handlers: {
    readSwarmBoard: ({ providerThreadId, appDataDirOverride }) =>
      readSwarmBoard(providerThreadId, {
        appDataDir: appDataDirOverride,
      }),
    readSwarmScreenshot: ({ filePath, appDataDirOverride }) =>
      readSwarmScreenshot(filePath, {
        appDataDir: appDataDirOverride,
      }),
    readSwarmSummary: ({ providerThreadId, appDataDirOverride }) =>
      readSwarmSummary(providerThreadId, {
        appDataDir: appDataDirOverride,
      }),
  },
});
