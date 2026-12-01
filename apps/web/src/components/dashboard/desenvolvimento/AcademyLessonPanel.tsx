"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { LearningPlayerLesson } from "@/lib/desenvolvimento-types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Exercise = NonNullable<LearningPlayerLesson["academy"]>["exercises"][number];

function useEnglishSpeech() {
  const [supported, setSupported] = useState(false);
  useEffect(() => {
    setSupported(typeof window !== "undefined" && "speechSynthesis" in window);
  }, []);
  const speak = (text: string, slow = false) => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-US";
    utterance.rate = slow ? 0.75 : 1;
    window.speechSynthesis.speak(utterance);
  };
  return { supported, speak };
}

export function AcademyLessonPanel({
  lesson,
  preview,
  previewKey,
  enrollmentId,
}: {
  lesson: LearningPlayerLesson;
  preview: boolean;
  previewKey?: string;
  enrollmentId?: string;
}) {
  const academy = lesson.academy;
  const { supported, speak } = useEnglishSpeech();
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  if (!academy) return null;

  const submit = async (exercise: Exercise) => {
    const raw = answers[exercise.id] ?? "";
    const body =
      exercise.type === "mc"
        ? { selectedIndex: Number(raw) }
        : exercise.type === "tf"
          ? { value: raw === "true" }
          : exercise.type === "fill"
            ? { value: raw }
            : { pairs: Object.fromEntries((exercise.lefts ?? []).map((left) => [left, answers[`${exercise.id}:${left}`] ?? ""])) };
    const url = preview
      ? `/desenvolvimento/preview/${previewKey}/lessons/${lesson.contentKey}/exercises/${exercise.id}`
      : `/desenvolvimento/enrollments/${enrollmentId}/lessons/${lesson.id}/exercises/${exercise.id}`;
    const { data } = await api.post<{ correct: boolean; explanation: string }>(url, body);
    setFeedback((current) => ({
      ...current,
      [exercise.id]: `${data.correct ? "Correto." : "Ainda não."} ${data.explanation}`,
    }));
  };

  return (
    <div className="mt-4 space-y-5 text-sm">
      <p>{academy.context}</p>
      <div>
        <h3 className="font-semibold">Objetivos</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {academy.objectives.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </div>
      {!supported ? (
        <p className="text-muted-foreground">Leitura em voz indisponível neste navegador. O texto segue disponível.</p>
      ) : null}
      <div className="space-y-2">
        <h3 className="font-semibold">Vocabulário</h3>
        {academy.vocabulary.map((item) => (
          <div key={item.en} className="rounded-md border border-border/60 p-3">
            <p className="font-medium">{item.en}</p>
            <p className="text-muted-foreground">{item.pt}</p>
            <p>{item.usage}</p>
            {supported ? (
              <div className="mt-2 flex gap-2">
                <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => speak(item.en)}>
                  Ouvir
                </Button>
                <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => speak(item.en, true)}>
                  Mais devagar
                </Button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div className="space-y-2">
        <h3 className="font-semibold">Exemplos</h3>
        {academy.examples.map((item) => (
          <p key={item.en}>
            {item.en}
            <span className="block text-muted-foreground">{item.pt}</span>
          </p>
        ))}
        {supported ? (
          <Button type="button" size="sm" variant="outline" className="min-h-11" onClick={() => speak(academy.examples.map((item) => item.en).join(". "))}>
            Ouvir exemplos
          </Button>
        ) : null}
      </div>
      <div>
        <h3 className="font-semibold">Diálogo</h3>
        {academy.dialogue.map((line) => (
          <p key={`${line.speaker}-${line.en}`} className="mt-2">
            <strong>{line.speaker}:</strong> {line.en}
            <span className="block text-muted-foreground">{line.pt}</span>
          </p>
        ))}
        {supported ? (
          <Button type="button" size="sm" variant="outline" className="mt-2 min-h-11" onClick={() => speak(academy.dialogue.map((line) => line.en).join(". "))}>
            Ouvir diálogo
          </Button>
        ) : null}
      </div>
      <p>
        <strong>Orientação: </strong>
        {academy.grammar}
      </p>
      <div className="space-y-3">
        <h3 className="font-semibold">Exercícios</h3>
        {academy.exercises.map((exercise) => (
          <div key={exercise.id} className="rounded-md border border-border/60 p-3">
            <p className="font-medium">{exercise.prompt}</p>
            {exercise.type === "mc" ? (
              <div className="mt-2 space-y-1">
                {exercise.options?.map((option, index) => (
                  <label key={option} className="flex min-h-11 items-center gap-2">
                    <input
                      type="radio"
                      name={exercise.id}
                      checked={answers[exercise.id] === String(index)}
                      onChange={() => setAnswers((current) => ({ ...current, [exercise.id]: String(index) }))}
                    />
                    {option}
                  </label>
                ))}
              </div>
            ) : null}
            {exercise.type === "tf" ? (
              <div className="mt-2 flex gap-3">
                {["true", "false"].map((value) => (
                  <label key={value} className="flex min-h-11 items-center gap-2">
                    <input
                      type="radio"
                      name={exercise.id}
                      checked={answers[exercise.id] === value}
                      onChange={() => setAnswers((current) => ({ ...current, [exercise.id]: value }))}
                    />
                    {value === "true" ? "Verdadeiro" : "Falso"}
                  </label>
                ))}
              </div>
            ) : null}
            {exercise.type === "fill" ? (
              <Input
                className="mt-2"
                value={answers[exercise.id] ?? ""}
                onChange={(event) => setAnswers((current) => ({ ...current, [exercise.id]: event.target.value }))}
              />
            ) : null}
            {exercise.type === "match_en_pt" || exercise.type === "match_pt_en" ? (
              <div className="mt-2 space-y-2">
                {exercise.lefts?.map((left) => (
                  <label key={left} className="block">
                    {left}
                    <select
                      className="mt-1 min-h-11 w-full rounded-md border border-input bg-background px-3 text-foreground"
                      value={answers[`${exercise.id}:${left}`] ?? ""}
                      onChange={(event) =>
                        setAnswers((current) => ({ ...current, [`${exercise.id}:${left}`]: event.target.value }))
                      }
                    >
                      <option value="">Selecione…</option>
                      {exercise.rights?.map((right) => (
                        <option key={right} value={right}>
                          {right}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            ) : null}
            <Button type="button" className="mt-3 min-h-11" onClick={() => void submit(exercise)}>
              Enviar resposta
            </Button>
            {feedback[exercise.id] ? <p className="mt-2">{feedback[exercise.id]}</p> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
