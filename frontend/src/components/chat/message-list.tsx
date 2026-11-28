import { useMemo, useRef } from "react"
import { CircleAlertIcon } from "lucide-react"

import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Spinner } from "@/components/ui/spinner"
import { Trace, TraceIcon, TraceLine, TraceTitle } from "@/components/ui/trace"
import { buildBlocks } from "@/lib/blocks"
import { useDelayedFlag } from "@/lib/smooth-text"
import type { ThreadView } from "@/lib/events"
import { Appear } from "./appear"
import { AssistantTurn } from "./turn"

/** The thread, on the AI Elements Message Scroller. It follows new output
 * while the user is at the bottom and stays put if they scroll up. (No
 * scroll anchor: anchoring the user's message at the top let long replies
 * run off the bottom, which read as scrolling having stopped.)
 * Mount with key={threadId} so each thread gets its own scroll state. */
export function MessageList({ view, empty }: { view?: ThreadView; empty: React.ReactNode }) {
  // Items present when the thread was opened are history: not animated.
  const initial = useRef<Set<string> | null>(null)
  if (view && !initial.current) initial.current = new Set(view.order)
  const isNew = (id: string) => !!initial.current && !initial.current.has(id)

  const blocks = useMemo(() => (view ? buildBlocks(view.order, view.items) : []), [view?.order, view?.items])
  const approvals = useMemo(() => Object.values(view?.approvals ?? {}), [view?.approvals])

  const last = view?.order.length ? view.items[view.order[view.order.length - 1]] : undefined
  // "Working" covers real silences only (waiting for the model, a slow
  // tool), not the instant between one item ending and the next starting.
  const idle = !!view?.running && approvals.length === 0 && last?.status !== "in_progress"
  const working = useDelayedFlag(idle, 400)

  if (!view) return <div className="flex-1" />
  if (blocks.length === 0 && !view.running) return <>{empty}</>

  const lastReply = [...blocks].reverse().find((b) => b.kind === "assistant")

  return (
    <MessageScrollerProvider autoScroll defaultScrollPosition="end">
      <MessageScroller className="min-h-0 flex-1">
        <MessageScrollerViewport className="animate-in fade-in duration-200">
          <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-6 px-5 pt-6 pb-10">
            {blocks.map((b) =>
              b.kind === "user" ? (
                <MessageScrollerItem key={b.id} messageId={b.id}>
                  <Appear animate={isNew(b.id)}>
                    <Message align="end">
                      <MessageContent>
                        <Bubble align="end" variant="muted">
                          <BubbleContent className="whitespace-pre-wrap">{b.item.text}</BubbleContent>
                        </Bubble>
                      </MessageContent>
                    </Message>
                  </Appear>
                </MessageScrollerItem>
              ) : (
                <MessageScrollerItem key={b.id} messageId={b.id}>
                  <AssistantTurn
                    ids={b.ids}
                    items={view.items}
                    turn={b.turnId ? view.turns[b.turnId] : undefined}
                    // Approvals with no tool in this thread yet go on the last reply.
                    approvals={approvals.filter((a) => b.ids.includes(a.itemId ?? "") || (b === lastReply && !view.items[a.itemId ?? ""]))}
                    isNew={isNew}
                  />
                </MessageScrollerItem>
              ),
            )}
            {working && (
              <MessageScrollerItem messageId="working">
                <Appear animate>
                  <Trace>
                    <TraceLine status="running">
                      <TraceIcon>
                        <Spinner />
                      </TraceIcon>
                      <TraceTitle>Working</TraceTitle>
                    </TraceLine>
                  </Trace>
                </Appear>
              </MessageScrollerItem>
            )}
            {view.error && (
              <MessageScrollerItem messageId="error">
                <Appear animate>
                  <Item variant="outline" size="sm" className="border-destructive/40 bg-destructive/5">
                    <ItemMedia variant="icon" className="text-destructive">
                      <CircleAlertIcon />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle className="text-destructive">Something went wrong</ItemTitle>
                      <ItemDescription className="line-clamp-none whitespace-pre-wrap">{view.error}</ItemDescription>
                    </ItemContent>
                  </Item>
                </Appear>
              </MessageScrollerItem>
            )}
          </MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
