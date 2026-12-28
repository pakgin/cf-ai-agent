import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import {
  Badge,
  Button,
  Empty,
  InputArea,
  PoweredByCloudflare,
  Surface,
  Text
} from "@cloudflare/kumo";
import { Streamdown } from "streamdown";
import { code } from "@streamdown/code";
import {
  BrainIcon,
  ChatCircleDotsIcon,
  CircleIcon,
  GearIcon,
  MoonIcon,
  PaperPlaneRightIcon,
  StopIcon,
  SunIcon,
  TrashIcon,
  XCircleIcon
} from "@phosphor-icons/react";
import type { Memory } from "./memory";
import type { ChatAgent } from "./server";

// Sent with every chat request so the agent can resolve "at 9am" in the user's timezone.
const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const SUGGESTIONS = [
  "Remember that my favorite language is Rust",
  "What do you know about me?",
  "Remind me in 1 minute to stretch"
];

function ThemeToggle() {
  const [dark, setDark] = useState(
    () => document.documentElement.getAttribute("data-mode") === "dark"
  );

  const toggle = useCallback(() => {
    const mode = dark ? "light" : "dark";
    setDark(!dark);
    document.documentElement.setAttribute("data-mode", mode);
    document.documentElement.style.colorScheme = mode;
    localStorage.setItem("theme", mode);
  }, [dark]);

  return (
    <Button
      variant="secondary"
      shape="square"
      icon={dark ? <SunIcon size={16} /> : <MoonIcon size={16} />}
      onClick={toggle}
      aria-label="Toggle theme"
    />
  );
}

function ToolCall({ part }: { part: UIMessage["parts"][number] }) {
  if (!isToolUIPart(part)) return null;

  let icon = <GearIcon size={14} className="text-kumo-inactive animate-spin" />;
  let detail = "Running...";
  if (part.state === "output-available") {
    icon = <GearIcon size={14} className="text-kumo-inactive" />;
    detail = String(part.output);
  } else if (part.state === "output-error") {
    icon = <XCircleIcon size={14} className="text-kumo-danger" />;
    detail = part.errorText || "Tool call failed";
  }

  return (
    <div className="flex justify-start">
      <Surface className="max-w-[85%] px-3 py-2 rounded-xl ring ring-kumo-line">
        <div className="flex items-center gap-2">
          {icon}
          <Text size="xs" variant="secondary" bold>
            {getToolName(part)}
          </Text>
          <Text size="xs" variant="secondary">
            {detail}
          </Text>
        </div>
      </Surface>
    </div>
  );
}

function Message({
  message,
  isAnimating
}: {
  message: UIMessage;
  isAnimating: boolean;
}) {
  const parts = message.parts.map((part, i) => {
    if (isToolUIPart(part)) {
      // `reply` is the agent's "no action" choice, so there's nothing to show.
      return getToolName(part) === "reply" ? null : (
        <ToolCall key={i} part={part} />
      );
    }
    if (part.type !== "text" || !part.text) return null;

    if (message.role === "user") {
      return (
        <div key={i} className="flex justify-end">
          <div className="max-w-[85%] px-4 py-2.5 rounded-2xl rounded-br-md bg-kumo-contrast text-kumo-inverse leading-relaxed">
            {part.text}
          </div>
        </div>
      );
    }

    return (
      <div key={i} className="flex justify-start">
        <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-kumo-base text-kumo-default leading-relaxed">
          <Streamdown
            className="sd-theme rounded-2xl rounded-bl-md p-3"
            plugins={{ code }}
            controls={false}
            isAnimating={isAnimating}
          >
            {part.text}
          </Streamdown>
        </div>
      </div>
    );
  });

  return <div className="space-y-2">{parts}</div>;
}

function MemoryPanel({
  facts,
  onClear
}: {
  facts: string[];
  onClear: () => void;
}) {
  return (
    <aside
      aria-label="Memory"
      className="hidden md:block w-72 shrink-0 overflow-y-auto border-l border-kumo-line bg-kumo-base p-4"
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <BrainIcon size={16} className="text-kumo-subtle" />
          <Text size="sm" bold>
            Memory
          </Text>
          <Badge variant="secondary">{facts.length}</Badge>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onClear}
          disabled={facts.length === 0}
        >
          Clear
        </Button>
      </div>
      {facts.length === 0 ? (
        <Text size="xs" variant="secondary">
          Nothing yet. Tell me something about yourself.
        </Text>
      ) : (
        <ul className="space-y-2">
          {facts.map((fact) => (
            <li
              key={fact}
              className="text-sm text-kumo-default rounded-lg border border-kumo-line px-3 py-2"
            >
              {fact}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}

function Chat() {
  const [connected, setConnected] = useState(false);
  const [input, setInput] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // One fixed instance, so every tab and device shares the same history and memory.
  const agent = useAgent<ChatAgent, Memory>({
    agent: "ChatAgent",
    name: "me",
    onOpen: useCallback(() => setConnected(true), []),
    onClose: useCallback(() => setConnected(false), [])
  });
  const facts = agent.state?.facts ?? [];

  const {
    messages,
    sendMessage,
    clearHistory,
    stop,
    status,
    error,
    clearError
  } = useAgentChat({
    agent,
    body: { timeZone },
    experimental_throttle: 100
  });
  const isStreaming = status === "streaming" || status === "submitted";

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Re-focus the input after streaming ends
  useEffect(() => {
    if (!isStreaming) textareaRef.current?.focus();
  }, [isStreaming]);

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;
    sendMessage({ role: "user", parts: [{ type: "text", text: trimmed }] });
    setInput("");
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  };

  return (
    <div className="flex flex-col h-screen bg-kumo-elevated">
      <header className="px-5 py-4 bg-kumo-base border-b border-kumo-line">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-semibold text-kumo-default">
              Personal Agent
            </h1>
            <Badge variant="secondary">Llama 3.3</Badge>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <CircleIcon
                size={8}
                weight="fill"
                className={connected ? "text-kumo-success" : "text-kumo-danger"}
              />
              <Text size="xs" variant="secondary">
                {connected ? "Connected" : "Disconnected"}
              </Text>
            </div>
            <ThemeToggle />
            <Button
              variant="secondary"
              icon={<TrashIcon size={16} />}
              onClick={() => {
                clearHistory();
                clearError();
              }}
            >
              Clear chat
            </Button>
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        <main className="flex flex-col flex-1 min-w-0">
          <div className="flex-1 overflow-y-auto">
            <div className="max-w-3xl mx-auto px-5 py-6 space-y-5">
              {messages.length === 0 && (
                <Empty
                  icon={<ChatCircleDotsIcon size={32} />}
                  title="Start a conversation"
                  contents={
                    <div className="flex flex-wrap justify-center gap-2">
                      {SUGGESTIONS.map((prompt) => (
                        <Button
                          key={prompt}
                          variant="outline"
                          size="sm"
                          disabled={!connected || isStreaming}
                          onClick={() => send(prompt)}
                        >
                          {prompt}
                        </Button>
                      ))}
                    </div>
                  }
                />
              )}

              {messages.map((message, index) => (
                <Message
                  key={message.id}
                  message={message}
                  isAnimating={isStreaming && index === messages.length - 1}
                />
              ))}

              {/* Without this, a failed model call (quota, retired model) shows nothing at all. */}
              {error && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-xl ring ring-kumo-danger bg-kumo-base px-4 py-2.5"
                >
                  <div className="flex items-center gap-2">
                    <XCircleIcon size={16} className="text-kumo-danger" />
                    <Text size="sm">
                      Couldn't get a reply. Try again in a moment.
                    </Text>
                  </div>
                  <Button variant="ghost" size="sm" onClick={clearError}>
                    Dismiss
                  </Button>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>
          </div>

          <div className="border-t border-kumo-line bg-kumo-base">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
              className="max-w-3xl mx-auto px-5 py-4"
            >
              <div className="flex items-end gap-3 rounded-xl border border-kumo-line bg-kumo-base p-3 shadow-sm focus-within:ring-2 focus-within:ring-kumo-ring focus-within:border-transparent transition-shadow">
                <InputArea
                  ref={textareaRef}
                  value={input}
                  onValueChange={setInput}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send(input);
                    }
                  }}
                  onInput={(e) => {
                    const el = e.currentTarget;
                    el.style.height = "auto";
                    el.style.height = `${el.scrollHeight}px`;
                  }}
                  placeholder="Send a message..."
                  disabled={!connected || isStreaming}
                  rows={1}
                  className="flex-1 ring-0! focus:ring-0! shadow-none! bg-transparent! outline-none! resize-none max-h-40"
                />
                {isStreaming ? (
                  <Button
                    type="button"
                    variant="secondary"
                    shape="square"
                    aria-label="Stop generation"
                    icon={<StopIcon size={18} />}
                    onClick={stop}
                    className="mb-0.5"
                  />
                ) : (
                  <Button
                    type="submit"
                    variant="primary"
                    shape="square"
                    aria-label="Send message"
                    disabled={!input.trim() || !connected}
                    icon={<PaperPlaneRightIcon size={18} />}
                    className="mb-0.5"
                  />
                )}
              </div>
            </form>
            <div className="flex justify-center pb-3">
              <PoweredByCloudflare href="https://developers.cloudflare.com/agents/" />
            </div>
          </div>
        </main>

        <MemoryPanel
          facts={facts}
          onClear={() => agent.setState({ facts: [] })}
        />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center h-screen text-kumo-inactive">
          Loading...
        </div>
      }
    >
      <Chat />
    </Suspense>
  );
}
