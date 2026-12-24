"use client";
// A lesson as one page: the lesson text first, then the visuals, code, run commands, exercises, quiz and notes,
// stacked in that order. "On this page" (lesson/Toc) links to each section, so nothing waits behind a tab.
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { type PageContext } from "@/lib/ai/prompts";
import { markVisited, useProgress } from "@/lib/progress";
import { useResolvedTheme } from "@/lib/theme";
import { usePageContext } from "./ai/AIProvider";
import AskButton from "./ai/AskButton";
import Exercises from "./lesson/Exercises";
import Notes from "./lesson/Notes";
import Quiz from "./lesson/Quiz";
import Toc from "./lesson/Toc";
import Markdown from "./Markdown";
import { BASE, SLASH } from "./Nav";
import MarkComplete from "./progress/MarkComplete";
import RunPanel from "./RunPanel";
import Icon from "./ui/Icon";
import { WIDGETS, type LabData } from "./widgets";

type Snippet = { spec: string; file: string; symbol: string | null; language: string; code: string };
type Command = { script: string; args: string[]; note: string };

type Props = {
  id: string;
  href: string;
  title: string;
  sectionTitle: string;
  summary: string;
  facts: React.ReactNode; // the compact block above the lesson text: goal, what it builds on, where it is used
  body: string;
  recall: { cues: string[]; qa: [string, string][] }; // what the recall card checks against (cuesFromMarkdown, on the server)
  widgets: string[];
  lab: LabData;
  code: Snippet[];
  library: Snippet[];
  run: string;
  commands: Command[];
  exercises: string[];
  exercisesTitle: string;
  next: { href: string; title: string } | null;
};

/** Mounts its children once they are within a screen of the viewport, so a long lesson does not pay for every visual and code file up front. */
function Near({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (on || !ref.current) return;
    const show = () => setOn(true);
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && show(), { rootMargin: "800px 0px" });
    io.observe(ref.current);
    window.addEventListener("beforeprint", show); // a printed lesson includes every section
    return () => {
      io.disconnect();
      window.removeEventListener("beforeprint", show);
    };
  }, [on]);
  return on ? <>{children}</> : <div ref={ref} className="skeleton" style={{ height: 240 }} aria-busy="true" />;
}

export default function LessonView(props: Props) {
  const { id, href, title, sectionTitle, summary, facts, body, recall, widgets, lab, code, library, run, commands, exercises, exercisesTitle, next } = props;
  const exercisesLabel = exercisesTitle === "Exercises" ? "Exercises" : "Checklist";
  // The section ids are the old tab names, so links such as #try and ?tab=code still land in the right place.
  const sections = useMemo(
    () => [
      { id: "learn", label: "Lesson" },
      ...(widgets.length ? [{ id: "try", label: "Try it" }] : []),
      ...(code.length ? [{ id: "code", label: "Code" }] : []),
      ...(commands.length || run ? [{ id: "run", label: "Run" }] : []),
      ...(exercises.length ? [{ id: "exercises", label: exercisesLabel }] : []),
      { id: "quiz", label: "Quiz" },
      { id: "notes", label: "Notes" },
    ],
    [widgets.length, code.length, commands.length, run, exercises.length, exercisesLabel],
  );
  const progress = useProgress();
  const theme = useResolvedTheme();
  const [step, setStep] = useState("learn"); // the section on screen, reported by "On this page"

  useEffect(() => {
    markVisited(id, href, title);
    // #code or an old ?tab=code link. Panels above the target grow as they mount,
    // so hold the target in place until the page settles or the reader moves.
    let ro: ResizeObserver | undefined;
    let timer = 0;
    const stop = () => {
      ro?.disconnect();
      window.clearTimeout(timer);
    };
    const go = () => {
      stop();
      const key = window.location.hash.slice(1) || new URLSearchParams(window.location.search).get("tab");
      const el = key ? document.getElementById(key) : null;
      if (!el?.parentElement) return;
      el.scrollIntoView();
      ro = new ResizeObserver(() => el.scrollIntoView());
      ro.observe(el.parentElement);
      timer = window.setTimeout(stop, 3000);
    };
    go();
    const moves = ["wheel", "touchstart", "keydown"];
    window.addEventListener("hashchange", go);
    moves.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return () => {
      stop();
      window.removeEventListener("hashchange", go);
      moves.forEach((e) => window.removeEventListener(e, stop));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // what Ask AI can see
  const codeText = useMemo(() => code.map((c) => `# ${c.file}\n${c.code}`).join("\n\n"), [code]);
  const current = sections.find((s) => s.id === step);
  const context = useMemo<PageContext>(() => {
    const head = `Lesson: ${title}\nWeek: ${sectionTitle}\nGoal: ${summary}`;
    const onCode = step === "code" || step === "run";
    const tail = `${run ? `\n\n# How to run it\n${run}` : ""}${exercises.length ? `\n\n# Exercises\n${exercises.map((e, i) => `${i + 1}. ${e}`).join("\n")}` : ""}`;
    return {
      key: `lesson:${id}`,
      kind: "lesson",
      title,
      noteId: id,
      focus: current ? `the “${current.label}” section${onCode ? " (the lesson's Python code)" : step === "try" ? ` (interactive visuals: ${widgets.join(", ")})` : ""}` : undefined,
      text: onCode ? `${head}\n\n# Lesson code on screen\n${codeText}\n\n# Lesson text\n${body}${tail}` : `${head}\n\n# Lesson text\n${body}${tail}${codeText ? `\n\n# Code in this lesson\n${codeText}` : ""}`,
    };
  }, [id, title, sectionTitle, summary, body, run, exercises, widgets, codeText, step, current]);
  usePageContext(context);

  const done = !!progress.done[id];

  return (
    <div id="lesson-top" className="lesson with-toc">
      <Toc sections={sections} proseId="lesson-text" onActive={setStep} />
      <div className="lesson-flow">
        {facts}

        <section id="learn" aria-label="Lesson">
          <kr-guide className="kr-announce" />
          <div id="lesson-text"><Markdown>{body}</Markdown></div>
        </section>

        {widgets.length > 0 && (
          <section id="try">
            <h2 className="flow-title">Try it</h2>
            <kr-guide className="kr-host">These run the course&apos;s own algorithms in your browser, on the Nimbus Cloud handbook the lessons use. Predict what a change will do, then change the input and check.</kr-guide>
            <Near>
              {widgets.map((w) => {
                const Widget = WIDGETS[w];
                return Widget ? (
                  <section key={w} className="widget-frame">
                    <header>
                      <h3>{Widget.title}</h3>
                      <AskButton label="What should I try?" prompt={`Explain what the interactive visual “${Widget.title}” on this page demonstrates, and give me three things to try with its controls and what I should notice each time.`} />
                    </header>
                    <Widget.Component key={theme} data={lab} />
                  </section>
                ) : null;
              })}
            </Near>
          </section>
        )}

        {code.length > 0 && (
          <section id="code">
            <h2 className="flow-title">Code</h2>
            <p className="muted">The lesson&apos;s scripts, straight from <code>{href.split("/").pop()}</code>. Open them in your editor and change something.</p>
            <Near>
              {code.map((c) => (
                <section key={c.spec} className="code-file">
                  <div className="code-file-head"><Icon name="code" size={16} /><code>{c.file}</code><span className="muted small">{c.code.split("\n").length} lines</span></div>
                  <Markdown>{"```" + c.language + "\n" + c.code + "\n```"}</Markdown>
                </section>
              ))}
              {library.length > 0 && (
                <>
                  <h3 className="section-title">From the shared library</h3>
                  <p className="muted">The lesson builds on these files in <code>rag_common/</code> and <code>mcp_servers/</code>. Every later day and project imports them.</p>
                  {library.map((c) => (
                    <details key={c.spec} className="code-file collapsible card">
                      <summary><Icon name="box" size={16} /><code>{c.file}</code><span className="muted small">{c.code.split("\n").length} lines</span><Icon name="chevron-down" size={14} className="caret" /></summary>
                      <Markdown>{"```" + c.language + "\n" + c.code + "\n```"}</Markdown>
                    </details>
                  ))}
                </>
              )}
            </Near>
          </section>
        )}

        {(commands.length > 0 || run) && (
          <section id="run">
            <h2 className="flow-title">Run</h2>
            <p className="muted">
              Runs with the Python you started this app with, from the repository root, the same as typing it in a terminal. Change the arguments to ask your own question.
            </p>
            {commands.map((c) => <RunPanel key={c.script + c.args.join(" ")} script={c.script} args={c.args} note={c.note} />)}
            {run && (
              <details className="pipeline">
                <summary>What the README says about running it <Icon name="chevron-down" size={14} /></summary>
                <Markdown>{run}</Markdown>
              </details>
            )}
          </section>
        )}

        {exercises.length > 0 && (
          <section id="exercises">
            <h2 className="flow-title">{exercisesLabel}</h2>
            <Exercises id={id} title={title} items={exercises} heading={exercisesTitle} />
          </section>
        )}

        <section id="quiz">
          <h2 className="flow-title">Quiz</h2>
          <Quiz id={id} title={title} text={body} />
        </section>

        <section id="notes">
          <h2 className="flow-title">Notes</h2>
          <Notes id={id} />
        </section>

        <kr-recall
          world="rag"
          lesson-id={id}
          title={title}
          href={`${BASE}${href}${SLASH}`}
          // Set as attributes by hand: the element also has `cues` and `qa` properties, and React would write these JSON strings to them.
          ref={(el: HTMLElement | null) => {
            el?.setAttribute("cues", JSON.stringify(recall.cues));
            el?.setAttribute("qa", JSON.stringify(recall.qa));
          }}
        />

        <div className="lesson-end">
          <MarkComplete id={id} next={next} size="lg" />
        </div>
        {done && next && (
          <div className="up-next card">
            <span className="muted small">Up next</span>
            <Link href={next.href}><b>{next.title}</b> <Icon name="arrow-right" size={16} /></Link>
          </div>
        )}
      </div>
    </div>
  );
}
