import { useEffect, useState } from "react";
import { request } from "../api";
import { Badge, EmptyState, PageTitle } from "../components/UI";

export default function CasesPage() {
  const [cases, setCases] = useState([]);
  const [category, setCategory] = useState("All categories");

  useEffect(() => {
    request("/cases")
      .then(setCases)
      .catch(() => {});
  }, []);

  const categories = [
    "All categories",
    ...new Set(cases.map((testCase) => testCase.category)),
  ];
  const visibleCases =
    category === "All categories"
      ? cases
      : cases.filter((testCase) => testCase.category === category);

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
        >
          {categories.map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
        <span className="muted">
          Cases are loaded from local reviewed manifests.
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
                      description="No cases match this category."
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
