<script lang="ts">
  import { tick } from "svelte";
  import { SvelteMap } from "svelte/reactivity";
  import Icon from "../Icon.svelte";
  import Select from "../Select.svelte";
  import RecordPicker from "./RecordPicker.svelte";
  import { classifyStatus } from "../../lib/base-format";
  import {
    commonColumns, compareProperties, comparisonPlotSize as plotSize, formatPlotNumber,
    plotTables, propertyLink, propertyText, readComparisonRecord, readComparisonTable, suggestComparisonXAxis,
    type ComparisonRecord, type ComparisonTable,
  } from "../../lib/material-comparison";
  import { fileIcon } from "../../lib/panes";
  import { basename, dirOf, shownName } from "../../lib/paths";
  import { blobUrl } from "../../lib/raw";

  let { paths, onclose, onselect }: { paths: string[]; onclose: () => void; onselect: (path: string) => void } = $props();

  const MAX_RECORDS = 4;
  const ROW = "row";
  const colors = ["var(--accent)", "var(--red)", "var(--purple)", "var(--cyan)"];
  const dashes = ["", "7 4", "2 4", "10 4 2 4"];
  const options = $derived([...new Set(paths)]);
  let picked = $state<string[] | null>(null);
  const selected = $derived((picked ?? options.slice(0, 2)).filter((path) => options.includes(path)));
  let pickerOpen = $state(false);
  let addButton = $state<HTMLButtonElement>();
  let selection = $state<HTMLDivElement>();

  function focusSelection() {
    void tick().then(() => (addButton ?? selection?.querySelector<HTMLButtonElement>(".record-link"))?.focus());
  }

  function closePicker() {
    pickerOpen = false;
    focusSelection();
  }

  function addRecord(path: string) {
    if (selected.includes(path) || selected.length >= MAX_RECORDS) return;
    picked = [...selected, path];
    closePicker();
  }

  let results = $state.raw<ComparisonRecord[]>([]);
  const records = $derived(selected.flatMap((path) => results.find((result) => result.path === path) ?? []));
  const ready = $derived(records.length === selected.length);
  $effect(() => {
    const paths = selected;
    let active = true;
    void Promise.all(paths.map(async (path) => {
      try { return await readComparisonRecord(path); }
      catch { return { path, note: null, properties: {}, figures: [], tables: [], failed: true }; }
    })).then((items) => { if (active) results = items; });
    return () => { active = false; };
  });

  let differencesOnly = $state(false);
  const properties = $derived(compareProperties(records));
  const shownProperties = $derived(differencesOnly ? properties.filter((property) => property.differs) : properties);

  const tableChoices = new SvelteMap<string, string>();
  const figureChoices = new SvelteMap<string, string>();
  const tableRecords = $derived(records.filter((record) => record.tables.length > 0));
  const figureRecords = $derived(records.filter((record) => record.figures.length > 0));
  const chosenTables = $derived(tableRecords.map((record) => ({
    record: record.path,
    path: tableChoices.get(record.path) ?? record.tables[0],
  })));
  let tableResults = $state.raw<{ path: string; record: string; table: ComparisonTable | null }[]>([]);
  const activeTables = $derived(chosenTables.map(({ path, record }) => tableResults.find((result) => result.path === path && result.record === record)));
  const tables = $derived(activeTables.flatMap((result) => result?.table ?? []));
  const loadingTables = $derived(activeTables.some((value) => !value));
  $effect(() => {
    const selected = chosenTables;
    let active = true;
    if (selected.length >= 2) {
      void Promise.all(selected.map(async ({ path, record }) => ({
        path, record, table: await readComparisonTable(path, record).catch(() => null),
      }))).then((items) => { if (active) tableResults = items; });
    }
    return () => { active = false; };
  });

  const columns = $derived(commonColumns(tables));
  let xChoice = $state<string | null>();
  let yChoice = $state<string | null>(null);
  const xColumn = $derived(xChoice === undefined ? suggestComparisonXAxis(tables, columns)
    : xChoice !== null && columns.includes(xChoice) ? xChoice : null);
  const yColumns = $derived(columns.filter((column) => column !== xColumn));
  const yColumn = $derived(yChoice && yColumns.includes(yChoice) ? yChoice : yColumns[0]);
  const plot = $derived(yColumn === undefined ? null : plotTables(tables, xColumn, yColumn));
  const fileOptions = (files: string[]) => files.map((value) => ({ value, label: basename(value), note: dirOf(value) }));
  const seriesName = (path: string) => selected.filter((item) => shownName(item) === shownName(path)).length > 1 ? path : shownName(path);
</script>

<section class="comparison" aria-label="Compare records">
  <div class="comparison-content">
    <header class="comparison-header">
      <div class="heading">
        <span class="heading-icon"><Icon name="columns" size={22} /></span>
        <div>
          <h1>Compare records</h1>
          <p>Choose 2–4 files to compare their properties, figures and data</p>
        </div>
      </div>
      <button class="btn btn-ghost action" type="button" onclick={onclose}><Icon name="close" size={14} /> Close</button>
    </header>

    <div class="selection" bind:this={selection}>
      {#each selected as path (path)}
        <div class="record">
          <button type="button" class="record-link" title={path} onclick={() => onselect(path)}>
            <Icon name={fileIcon(path)} size={19} />
            <span class="record-text"><strong>{shownName(path)}</strong><small>{dirOf(path) || "Vault root"}</small></span>
          </button>
          <button type="button" class="icon-btn remove" aria-label={`Remove ${path} from comparison`}
            title="Remove from comparison" onclick={() => { picked = selected.filter((item) => item !== path); if (!pickerOpen) focusSelection(); }}>
            <Icon name="close" size={14} />
          </button>
        </div>
      {/each}
      {#if selected.length < MAX_RECORDS && selected.length < options.length}
        <button type="button" class="add-record" aria-expanded={pickerOpen} bind:this={addButton}
          onclick={() => { if (pickerOpen) closePicker(); else pickerOpen = true; }}><Icon name="plus" size={16} /> Add a record</button>
      {/if}
    </div>
    {#if pickerOpen}
      <div class="picker"><RecordPicker paths={options} exclude={selected} onpick={addRecord} onclose={closePicker} /></div>
    {/if}

    {#if selected.length < 2}
      <p class="empty" role="status">Select at least two files to compare</p>
    {:else if !ready}
      <p class="empty" role="status">Reading selected files…</p>
    {:else}
      {#if tableRecords.length >= 2}
        <section class="comparison-section" aria-label="Numeric data">
          <div class="section-heading">
            <h2><Icon name="chart" size={18} /> Numeric data</h2>
            {#if yColumns.length}
              <div class="axis-controls">
                <div class="axis-control"><span>X</span><Select label="X column" value={xColumn === null ? ROW : `col:${xColumn}`}
                  options={[{ value: ROW, label: "Row number" }, ...columns.filter((column) => column !== yColumn).map((column) => ({ value: `col:${column}`, label: column }))]}
                  onchange={(value) => { xChoice = value === ROW ? null : value.slice(4); }} /></div>
                <div class="axis-control"><span>Y</span><Select label="Y column" value={yColumn ?? ""}
                  options={yColumns.map((column) => ({ value: column, label: column }))}
                  onchange={(value) => { yChoice = value; }} /></div>
              </div>
            {/if}
          </div>

          {#if tableRecords.some((record) => record.tables.length > 1)}
            <div class="table-sources">
              {#each tableRecords as record (record.path)}
                <div class="table-source">
                  <span>{seriesName(record.path)}</span>
                  <Select label={`Data file for ${record.path}`} value={tableChoices.get(record.path) ?? record.tables[0]}
                    options={fileOptions(record.tables)} onchange={(path) => { tableChoices.set(record.path, path); }} />
                </div>
              {/each}
            </div>
          {/if}

          {#if loadingTables}
            <p class="empty" role="status">Reading numeric data…</p>
          {:else}
            {#each activeTables as result}
              {#if result && !result.table}<p class="empty" role="status">Could not read {result.path}</p>{/if}
            {/each}
            {#if plot}
              <div class="plot-panel">
                <figure class="plot">
                  <figcaption>{yColumn} by {xColumn ?? "row number"}</figcaption>
                  <svg viewBox={`0 0 ${plotSize.width} ${plotSize.height}`} role="img" aria-label={`Overlay of ${yColumn} by ${xColumn ?? "row number"} for ${plot.series.map(({ table }) => seriesName(table.record)).join(", ")}`}>
                    {#each plot.yTicks as tick}
                      <line class="grid-line" x1={plotSize.left} x2={plotSize.right} y1={tick.at} y2={tick.at} />
                      <text class="tick" x={plotSize.left - 7} y={tick.at + 4} text-anchor="end">{tick.label}</text>
                    {/each}
                    {#each plot.xTicks as tick}
                      <line class="grid-line" x1={tick.at} x2={tick.at} y1={plotSize.top} y2={plotSize.bottom} />
                      <text class="tick" x={tick.at} y={plotSize.bottom + 18} text-anchor="middle">{tick.label}</text>
                    {/each}
                    <path class="plot-axis" d={`M${plotSize.left},${plotSize.top}V${plotSize.bottom}H${plotSize.right}`} />
                    {#each plot.series as series, index (series.table.record)}
                      <path d={series.line} stroke={colors[index]} stroke-dasharray={dashes[index]} stroke-width="2" vector-effect="non-scaling-stroke" fill="none" />
                      {#each series.dots as dot}<circle cx={dot.x} cy={dot.y} r="2.6" fill={colors[index]} />{/each}
                    {/each}
                  </svg>
                </figure>
                <table class="stats">
                  <thead><tr><th scope="col">Record</th><th scope="col">Points</th><th scope="col">Minimum</th><th scope="col">Maximum</th></tr></thead>
                  <tbody>
                    {#each plot.series as { table, count, min, max }, index (table.record)}
                      <tr>
                        <th scope="row">
                          <button type="button" class="source-link" title={table.path} onclick={() => onselect(table.path)}>
                            <svg width="19" height="8" aria-hidden="true"><line x1="1" x2="18" y1="4" y2="4" stroke={colors[index]} stroke-dasharray={dashes[index]} stroke-width="2" /></svg>
                            <span>{seriesName(table.record)}{#if table.path !== seriesName(table.record)}<small>{table.path}</small>{/if}</span>
                          </button>
                        </th>
                        <td>{count.toLocaleString()}</td><td>{formatPlotNumber(min)}</td><td>{formatPlotNumber(max)}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {:else if tables.length >= 2}
              <p class="empty" role="status">{columns.length ? "No finite values in the selected columns" : "The selected data files have no numeric columns with matching names"}</p>
            {/if}
          {/if}
        </section>
      {/if}

      {#if figureRecords.length}
        <section class="comparison-section" aria-label="Figures">
          <div class="section-heading"><h2><Icon name="image" size={18} /> Figures</h2></div>
          <div class="figures">
            {#each figureRecords as record (record.path)}
              {@const figure = figureChoices.get(record.path) ?? record.figures[0]}
              <figure class="figure-preview">
                <figcaption>
                  <strong>{seriesName(record.path)}</strong>
                  {#if record.figures.length > 1}
                    <Select label={`Figure for ${record.path}`} value={figure} options={fileOptions(record.figures)}
                      onchange={(path) => { figureChoices.set(record.path, path); }} />
                  {/if}
                </figcaption>
                <div class="figure-frame">
                  {#await blobUrl(figure)}
                    <span role="status" class="muted">Loading figure…</span>
                  {:then src}
                    <button class="figure-image" type="button" aria-label={`Open ${figure}`} onclick={() => onselect(figure)}>
                      <img {src} alt={basename(figure)} loading="lazy" />
                    </button>
                  {:catch}
                    <span role="status" class="muted">Could not load figure</span>
                  {/await}
                </div>
                <button class="source-link figure-path" type="button" title={figure} onclick={() => onselect(figure)}>{figure}<Icon name="arrow-right" size={13} /></button>
              </figure>
            {/each}
          </div>
        </section>
      {/if}

      <section class="comparison-section" aria-label="Properties">
        <div class="section-heading">
          <h2><Icon name="table" size={18} /> Properties</h2>
          <label class="difference-control"><input type="checkbox" bind:checked={differencesOnly} class="kandinsky-check" /> Show only differences</label>
        </div>
        <div class="property-scroll">
          <table class="properties" aria-label="Property comparison" style:min-width={`${106 + records.length * 140}px`}>
            <thead>
              <tr><th scope="col">Property</th>{#each records as { path } (path)}<th scope="col" title={path}>{shownName(path)}</th>{/each}</tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Path</th>
                {#each records as { path, failed } (path)}
                  <td><button class="source-link" type="button" onclick={() => onselect(path)}>{path}</button>
                    {#if failed}<small class="error">Could not read properties</small>{/if}
                  </td>
                {/each}
              </tr>
              {#each shownProperties as { key, values, differs } (key)}
                <tr class:differs>
                  <th scope="row" aria-label={differs ? `${key} differs` : undefined}>{key === "status" ? "Status" : key === "source" ? "Source" : key}
                    {#if differs}<span class="difference-mark" title="Different values" aria-hidden="true"></span>{/if}
                  </th>
                  {#each values as value, index (records[index].path)}
                    <td>
                      {#if value === undefined || value === ""}
                        <span class="muted" aria-label="No value">—</span>
                      {:else if key === "status" && typeof value === "string" && value.trim()}
                        {@const status = classifyStatus(value)}
                        <span class="status tone-{status.tone}">{status.label}</span>
                      {:else}
                        <div class="values">
                          {#each Array.isArray(value) ? value : [value] as item}
                            {@const target = propertyLink(item, records[index].note ?? records[index].path, key)}
                            {#if target}
                              <button type="button" class="source-link" title={target} onclick={() => onselect(target)}><Icon name="link" size={13} /> {target}</button>
                            {:else}
                              <span class:numeric={typeof item === "number"}>{propertyText(item)}</span>
                            {/if}
                          {:else}<span class="muted">[]</span>{/each}
                        </div>
                      {/if}
                    </td>
                  {/each}
                </tr>
              {:else}
                <tr><td class="no-differences" colspan={records.length + 1}>{records.some((record) => record.failed) ? "Could not compare all properties" : "The selected records have the same properties"}</td></tr>
              {/each}
            </tbody>
          </table>
        </div>
      </section>
    {/if}
  </div>
</section>

<style>
  .comparison { container: record-comparison / inline-size; flex: 1; min-height: 0; min-width: 0; overflow: auto; background: var(--bg); color: var(--text); }
  .comparison-content { max-width: 1140px; margin-inline: auto; display: grid; gap: 25px; padding: 26px clamp(14px, 4cqw, 40px) 36px; }
  .comparison-header, .section-heading, .heading, .action { display: flex; align-items: center; gap: 10px; }
  .comparison-header, .section-heading { justify-content: space-between; flex-wrap: wrap; }
  .heading { gap: 14px; }
  .heading-icon { width: 42px; height: 42px; display: grid; place-items: center; flex: none; background: var(--journal-wash); border-radius: var(--radius); color: var(--accent); }
  h1, h2, p { margin: 0; }
  h1 { font: var(--journal-title); color: var(--heading); letter-spacing: -.025em; }
  .heading p { color: var(--text-muted); font-size: calc(12.5px * var(--ui-scale, 1)); margin-top: 2px; }
  .selection { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 208px), 1fr)); gap: 8px; align-items: stretch; }
  .record, .add-record { min-width: 0; display: flex; align-items: center; gap: 8px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-alt); padding: 3px 7px; }
  .record-link { min-width: 0; flex: 1; display: flex; align-items: center; gap: 8px; text-align: left; padding: 5px 3px; border-radius: var(--radius-sm); }
  .record-link:hover { color: var(--accent); }
  .record-link > :global(svg) { flex-shrink: 0; color: var(--accent); }
  .record-text { min-width: 0; line-height: 1.4; overflow-wrap: anywhere; }
  .record-text strong, .record-text small { display: block; }
  small { font-size: calc(11px * var(--ui-scale, 1)); color: var(--text-muted); overflow-wrap: anywhere; }
  .remove { flex: none; }
  .add-record { min-height: 39px; padding: 6px 10px; color: var(--text-muted); background: var(--bg); border-style: dashed; }
  .add-record:hover, .add-record[aria-expanded="true"] { color: var(--accent); border-color: var(--accent); background: var(--accent-soft); }
  .picker { width: min(100%, 530px); margin-top: -15px; }
  .empty { color: var(--text-muted); padding: 12px 0; }
  .comparison-section { min-width: 0; display: grid; gap: 10px; }
  h2 { display: flex; gap: 8px; align-items: center; color: var(--heading); font: var(--journal-section); }
  h2 :global(svg) { color: var(--accent); }
  .axis-controls, .axis-control { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
  .axis-control { color: var(--text-muted); }
  .axis-control :global(.select) { min-width: 112px; }
  .table-sources { display: flex; flex-wrap: wrap; gap: 8px 14px; }
  .table-source { display: grid; gap: 3px; min-width: 0; font-size: calc(12px * var(--ui-scale, 1)); color: var(--text-muted); }
  .plot-panel { border: 1px solid var(--border); border-radius: var(--radius); }
  .plot { margin: 0; padding: 12px 14px 0; }
  .plot figcaption { color: var(--text-muted); font-size: calc(12px * var(--ui-scale, 1)); }
  .plot svg { width: 100%; height: auto; max-height: 300px; display: block; font-family: var(--font-ui); }
  .grid-line { stroke: var(--border); stroke-width: 1; }
  .plot-axis { stroke: var(--text-faint); stroke-width: 1; fill: none; }
  .tick { fill: var(--text-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
  .stats td, .stats th:not(:first-child) { text-align: right; }
  .stats small { display: block; }
  .figures { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr)); gap: 11px; align-items: start; }
  .figure-preview { margin: 0; min-width: 0; display: grid; gap: 5px; }
  .figure-preview figcaption { overflow-wrap: anywhere; display: grid; gap: 5px; }
  .figure-frame { display: grid; place-items: center; aspect-ratio: 5 / 3; background: var(--bg-alt); border: 1px solid var(--border); border-radius: var(--radius-sm); min-height: 0; overflow: hidden; }
  .figure-image { width: 100%; height: 100%; min-height: 0; display: grid; place-items: center; }
  .figure-image:hover { background: var(--bg-hover); }
  .figure-image:focus-visible { outline-offset: -2px; }
  .figure-image img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .figure-path { font-size: calc(11.5px * var(--ui-scale, 1)); }
  .difference-control { display: flex; align-items: baseline; gap: 6px; color: var(--text-muted); font-size: calc(12px * var(--ui-scale, 1)); cursor: pointer; }
  .property-scroll { overflow: auto; min-width: 0; border: 1px solid var(--border); border-radius: var(--radius); }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; text-align: left; font-size: calc(12.5px * var(--ui-scale, 1)); font-variant-numeric: tabular-nums; }
  th, td { padding: 7px 10px; vertical-align: top; border-bottom: 1px solid var(--border); overflow-wrap: anywhere; }
  tbody > tr:last-child > * { border-bottom: 0; }
  thead th { background: var(--bg-alt); color: var(--text-muted); font-weight: 550; }
  tbody th { font-weight: 600; }
  .stats th:first-child { width: 46%; }
  .properties th:first-child { width: 106px; }
  .properties thead th:not(:first-child) { color: var(--heading); }
  .properties tr.differs { background: var(--accent-soft); }
  .difference-mark { display: inline-block; flex: none; width: 6px; height: 6px; background: var(--accent); border-radius: 50%; margin-left: 3px; vertical-align: .12em; }
  .properties .no-differences { color: var(--text-muted); }
  .values { display: grid; gap: 2px; }
  .source-link { color: var(--accent); text-align: left; display: inline-flex; gap: 5px; align-items: baseline; overflow-wrap: anywhere; max-width: 100%; }
  .source-link :global(svg) { flex: none; }
  .source-link:hover { text-decoration: underline; }
  .error { display: block; color: var(--red); }
  .status { display: inline-flex; align-items: baseline; gap: 5px; font-weight: 550; color: var(--status-tone, var(--text-muted)); }
  .status::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }
  .tone-done { --status-tone: var(--green); }
  .tone-progress { --status-tone: var(--accent); }
  .tone-blocked { --status-tone: var(--red); }
  .tone-review { --status-tone: var(--purple); }
  .numeric { font-variant-numeric: tabular-nums; }
  @container record-comparison (max-width: 500px) {
    .comparison-content { gap: 19px; padding-top: 14px; }
    .heading-icon { display: none; }
    .plot { padding-inline: 5px; }
    .stats th:first-child { width: 36%; }
    .stats th, .stats td { padding-inline: 6px; }
  }
</style>
