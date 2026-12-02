export const formatPercent = (value) =>
  value == null ? "-" : `${Math.round(value * 100)}%`;

export const formatTimestamp = (value) =>
  value ? new Date(value).toLocaleString() : "-";

export const datasetKey = (testCase) =>
  `${testCase.dataset_id || "local"} :: ${testCase.dataset_version || "local"}`;
