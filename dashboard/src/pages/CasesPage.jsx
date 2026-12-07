import { useEffect, useMemo, useState } from "react";
import { request } from "../api";
import { datasetKey } from "../utils/format";
import { Badge, EmptyState, PageTitle } from "../components/UI";

export default function CasesPage() {
  const [cases, setCases] = useState([]);
  const [category, setCategory] = useState("All categories");
  const [dataset, setDataset] = useState("All datasets");
  const [query, setQuery] = useState("");

  useEffect(() => {
    request("/cases")
      .then(setCases)
      .catch(() => {});
  }, []);

  const categories = useMemo(
    () => [
      "All categories",
      ...new Set(cases.map((testCase) => testCase.category)),
    ],
    [cases],
  );

  const datasets = useMemo(
    () => [
      "All datasets",
      ...new Set(cases.map((testCase) => datasetKey(testCase))),
    ],
    [cases],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const visibleCases = cases.filter((testCase) => {
    const matchCategory =
      category === "All categories" || testCase.category === category;
    const matchDataset =
      dataset === "All datasets" || datasetKey(testCase) === dataset;
    const matchQuery =
      !normalizedQuery ||
      testCase.case_id.toLowerCase().includes(normalizedQuery) ||
      testCase.prompt.toLowerCase().includes(normalizedQuery) ||
      (testCase.tags || []).some((tag) =>
        tag.toLowerCase().includes(normalizedQuery),
      );
    return matchCategory && matchDataset && matchQuery;
  });

  return (
    <>
      <PageTitle
        eyebrow="REVIEWED INPUTS"
        title="Test cases"
        detail="Transparent inventory of prompts and expected behavior."
        actions={<Badge kind="green">{cases.length} ACTIVE</Badge>}
      />
      <div className="filter-row">
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          aria-label="Filter by category"
        >
          {categories.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <select
          value={dataset}
          onChange={(event) => setDataset(event.target.value)}
          aria-label="Filter by dataset"
        >
          {datasets.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search case ID, prompt, or tag..."
          aria-label="Search test cases"
          style={{
            height: 37,
            border: "1px solid #e2e7ef",
            borderRadius: 7,
            padding: "0 10px",
            fontSize: 11,
            minWidth: 220,
          }}
        />
        <span className="muted">
          Showing {visibleCases.length} of {cases.length} cases.
        </span>
      </div>
      <section className="panel table-panel">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Case</th>
                <th>Dataset</th>
                <th>Category</th>
                <th>Prompt</th>
                <th>Expected behavior</th>
              </tr>
            </thead>
            <tbody>
              {visibleCases.length
                ? visibleCases.map((testCase) => (
                    <tr
                      key={`${testCase.dataset_id}:${testCase.dataset_version}:${testCase.case_id}`}
                    >
                      <td>
                        <b className="mono">{testCase.case_id}</b>
                      </td>
                      <td>
                        {testCase.dataset_id} · {testCase.dataset_version}
                      </td>
                      <td>
                        <Badge kind="blue">{testCase.category}</Badge>
                      </td>
                      <td className="prompt-cell">{testCase.prompt}</td>
                      <td className="prompt-cell">
                        {testCase.expected_behavior || "-"}
                      </td>
                    </tr>
                  ))
                : null}
              {!visibleCases.length && (
                <tr>
                  <td colSpan="5">
                    <EmptyState
                      title="No test cases"
                      description="No cases match this filter."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
