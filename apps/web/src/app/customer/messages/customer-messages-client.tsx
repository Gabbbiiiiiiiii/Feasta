"use client";

import {
  ArrowLeft,
  Building2,
  ExternalLink,
  Info,
  MessageSquareText,
  RefreshCw,
  Send,
} from "lucide-react";
import Link from "next/link";
import {usePathname, useRouter} from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import {CursorPagination} from "@/components/data";
import {formatPageLabel} from "@/lib/pagination";
import {PageHeading} from "@/components/layout/page-heading";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {
  CUSTOMER_CHAT_MESSAGE_MAX_LENGTH,
  markCustomerChatRoomRead,
  sendCustomerChatMessage,
  subscribeToCustomerChatMessages,
} from "@/lib/customer/messages/customer-chat-client";
import type {
  CustomerChatMessage,
  CustomerChatMessagePage,
  CustomerChatRoom,
  CustomerChatRoomDetail,
  CustomerChatRoomFilters,
  CustomerChatRoomPage,
} from "@/lib/customer/messages/customer-chat-types";
import {
  chronologicalChatMessages,
  mergeChatMessages,
} from "@/lib/messaging/message-collection";
import {cn} from "@/lib/utils";

import {
  loadCustomerChatMessagesAction,
  loadCustomerChatRoomAction,
  loadCustomerChatRoomsAction,
} from "./actions";

type CustomerMessagesClientProps = {
  initialFilters: CustomerChatRoomFilters;
  initialPage: CustomerChatRoomPage;
  initialRoom: CustomerChatRoomDetail | null;
  initialMessages: CustomerChatMessagePage | null;
  initialSelectionError: boolean;
};

const FIRST_PAGE_CURSOR = "__first_customer_chat_page__";

export function CustomerMessagesClient({
  initialFilters,
  initialPage,
  initialRoom,
  initialMessages,
  initialSelectionError,
}: CustomerMessagesClientProps) {
  const pathname = usePathname();
  const router = useRouter();
  const initialMessageItems = chronologicalChatMessages(
    initialMessages?.messages ?? [],
  );
  const [roomPage, setRoomPage] = useState(initialPage);
  const [roomFilters, setRoomFilters] = useState(initialFilters);
  const [roomCursorHistory, setRoomCursorHistory] = useState<string[]>([]);
  const [roomPageNumber, setRoomPageNumber] = useState(1);
  const [roomsLoading, setRoomsLoading] = useState(false);
  const [roomsError, setRoomsError] = useState<string | null>(null);
  const [selectedRoom, setSelectedRoom] = useState(initialRoom);
  const [messagePage, setMessagePage] = useState(initialMessages);
  const [messages, setMessages] = useState(initialMessageItems);
  const messagesRef = useRef(initialMessageItems);
  const messageIdsRef = useRef(new Set(initialMessageItems.map((item) => item.id)));
  const [selectionLoading, setSelectionLoading] = useState(false);
  const [selectionError, setSelectionError] = useState<string | null>(
    initialSelectionError
      ? "That conversation is unavailable or does not belong to your account."
      : null,
  );
  const [messagesError, setMessagesError] = useState<string | null>(null);
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [mobileConversationOpen, setMobileConversationOpen] = useState(
    initialRoom !== null,
  );
  const [composer, setComposer] = useState("");
  const [sending, setSending] = useState(false);
  const [sendStatus, setSendStatus] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const readInFlight = useRef(new Set<string>());
  const readQueued = useRef(new Set<string>());
  const unreadOnSubscription = useRef(initialRoom?.unreadCount ?? 0);
  const lastMarkedIncomingMessage = useRef<string | null>(null);
  const messageViewport = useRef<HTMLDivElement | null>(null);
  const shouldScrollToNewest = useRef(initialRoom !== null);

  const replaceMessages = useCallback((next: readonly CustomerChatMessage[]) => {
    const normalized = chronologicalChatMessages(next);
    messagesRef.current = normalized;
    messageIdsRef.current = new Set(normalized.map((item) => item.id));
    setMessages(normalized);
  }, []);

  const mergeIntoMessages = useCallback((incoming: readonly CustomerChatMessage[]) => {
    replaceMessages(mergeChatMessages(messagesRef.current, incoming));
  }, [replaceMessages]);

  const updateRoomPreview = useCallback((
    roomId: string,
    newestWindow: readonly CustomerChatMessage[],
  ) => {
    const newestMessage = chronologicalChatMessages(newestWindow).at(-1);
    if (!newestMessage) return;

    const mergePreview = <Room extends CustomerChatRoom>(room: Room): Room => {
      if (
        room.id !== roomId ||
        Date.parse(newestMessage.createdAt) < Date.parse(room.lastMessageAt)
      ) {
        return room;
      }

      if (
        room.lastMessage === newestMessage.text &&
        room.lastMessageAt === newestMessage.createdAt &&
        room.lastMessageFrom === newestMessage.sender
      ) {
        return room;
      }

      return {
        ...room,
        lastMessage: newestMessage.text,
        lastMessageAt: newestMessage.createdAt,
        lastMessageFrom: newestMessage.sender,
      };
    };

    setRoomPage((current) => {
      const matchingRoom = current.rooms.find((room) => room.id === roomId);
      if (!matchingRoom) return current;

      const updatedRoom = mergePreview(matchingRoom);
      if (updatedRoom === matchingRoom) return current;

      return {
        ...current,
        rooms: current.rooms
          .map((room) => room.id === roomId ? updatedRoom : room)
          .sort(compareCustomerChatRooms),
      };
    });
    setSelectedRoom((current) => current ? mergePreview(current) : current);
  }, []);

  const updateUnread = useCallback((roomId: string, unreadCount: number) => {
    unreadOnSubscription.current = unreadCount;
    setRoomPage((current) => ({
      ...current,
      rooms: current.rooms.map((room) =>
        room.id === roomId ? {...room, unreadCount} : room,
      ),
    }));
    setSelectedRoom((current) =>
      current?.id === roomId ? {...current, unreadCount} : current,
    );
  }, []);

  const markRoomRead = useCallback(async function markRead(roomId: string) {
    if (readInFlight.current.has(roomId)) {
      readQueued.current.add(roomId);
      return;
    }
    readInFlight.current.add(roomId);
    try {
      await markCustomerChatRoomRead(roomId);
      updateUnread(roomId, 0);
    } catch {
      // A counter reset must not prevent the customer from reading history.
    } finally {
      readInFlight.current.delete(roomId);
      if (readQueued.current.delete(roomId)) void markRead(roomId);
    }
  }, [updateUnread]);

  useEffect(() => {
    const roomId = selectedRoom?.id;
    if (!roomId) return;

    let active = true;
    let initialized = false;
    let unsubscribe: (() => void) | undefined;
    void subscribeToCustomerChatMessages(
      roomId,
      (newestWindow) => {
        if (!active) return;
        const incomingProviderMessage = initialized
          ? newestWindow.find(
              (message) =>
                message.sender === "provider" &&
                !messageIdsRef.current.has(message.id),
            )
          : null;
        mergeIntoMessages(newestWindow);
        updateRoomPreview(roomId, newestWindow);
        shouldScrollToNewest.current = true;
        initialized = true;
        if (
          incomingProviderMessage &&
          lastMarkedIncomingMessage.current !== incomingProviderMessage.id
        ) {
          lastMarkedIncomingMessage.current = incomingProviderMessage.id;
          void markRoomRead(roomId);
        }
      },
      (message) => {
        if (active) setRealtimeError(message);
      },
    ).then((stop) => {
      if (!active) return stop();
      unsubscribe = stop;
      if (unreadOnSubscription.current > 0) {
        unreadOnSubscription.current = 0;
        void markRoomRead(roomId);
      }
    }).catch(() => {
      if (active) {
        setRealtimeError(
          "Live message updates are unavailable. Use Refresh messages to check again.",
        );
      }
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [markRoomRead, mergeIntoMessages, selectedRoom?.id, updateRoomPreview]);

  useEffect(() => {
    if (!shouldScrollToNewest.current) return;
    shouldScrollToNewest.current = false;
    messageViewport.current?.scrollTo?.({
      top: messageViewport.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages]);

  async function loadRoomPage(
    filters: CustomerChatRoomFilters,
    history: string[],
    pageNumber: number,
  ) {
    setRoomsLoading(true);
    setRoomsError(null);
    try {
      const page = await loadCustomerChatRoomsAction(filters);
      setRoomPage(page);
      setRoomFilters(filters);
      setRoomCursorHistory(history);
      setRoomPageNumber(pageNumber);
    } catch {
      setRoomsError("Conversations could not be loaded. Please try again.");
    } finally {
      setRoomsLoading(false);
    }
  }

  async function openConversation(chatRoomId: string) {
    if (selectionLoading) return;
    setSelectionLoading(true);
    setSelectionError(null);
    setMessagesError(null);
    setRealtimeError(null);
    setSendError(null);
    setSendStatus(null);
    try {
      const [room, page] = await Promise.all([
        loadCustomerChatRoomAction(chatRoomId),
        loadCustomerChatMessagesAction(chatRoomId, {
          pageSize: 20,
          cursor: null,
        }),
      ]);
      setSelectedRoom(room);
      unreadOnSubscription.current = room.unreadCount;
      setMessagePage(page);
      replaceMessages(page.messages);
      setMobileConversationOpen(true);
      shouldScrollToNewest.current = true;
      router.replace(`${pathname}?room=${encodeURIComponent(room.id)}`, {
        scroll: false,
      });
    } catch {
      setSelectionError(
        "That conversation is unavailable or does not belong to your account.",
      );
    } finally {
      setSelectionLoading(false);
    }
  }

  async function refreshMessages() {
    if (!selectedRoom) return;
    setMessagesError(null);
    try {
      const page = await loadCustomerChatMessagesAction(selectedRoom.id, {
        pageSize: 20,
        cursor: null,
      });
      mergeIntoMessages(page.messages);
      setRealtimeError(null);
      shouldScrollToNewest.current = true;
    } catch {
      setMessagesError("Messages could not be refreshed. Please try again.");
    }
  }

  async function loadOlderMessages() {
    if (!selectedRoom || !messagePage?.nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    setMessagesError(null);
    try {
      const page = await loadCustomerChatMessagesAction(selectedRoom.id, {
        pageSize: 20,
        cursor: messagePage.nextCursor,
      });
      mergeIntoMessages(page.messages);
      setMessagePage(page);
    } catch {
      setMessagesError("Older messages could not be loaded. Please try again.");
    } finally {
      setLoadingOlder(false);
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRoom?.canSendMessages || sending) return;
    const normalized = composer.trim();
    if (
      normalized.length === 0 ||
      normalized.length > CUSTOMER_CHAT_MESSAGE_MAX_LENGTH
    ) return;

    setSending(true);
    setSendError(null);
    setSendStatus(null);
    try {
      await sendCustomerChatMessage(selectedRoom.id, normalized);
      setComposer("");
      setSendStatus("Message sent.");
      shouldScrollToNewest.current = true;
    } catch (error) {
      setSendError(
        error instanceof Error
          ? error.message
          : "The message could not be sent. Please try again.",
      );
    } finally {
      setSending(false);
    }
  }

  const previousRoomCursor = roomCursorHistory.at(-1) ?? null;

  return (
    <div
      className={cn(
        "grid min-w-0 gap-4 sm:gap-6",
        mobileConversationOpen && "max-lg:gap-3",
      )}
    >
      <PageHeading
        eyebrow="Your events"
        title="Messages"
        description="Communicate with providers connected to your FEASTA events."
        className={cn(
          "pb-3 sm:pb-4 [&>div>h1]:text-2xl sm:[&>div>h1]:text-3xl lg:[&>div>h1]:text-4xl",
          mobileConversationOpen && "max-lg:hidden",
        )}
      />

      {selectionError ? (
        <p
          role="alert"
          className="rounded-xl border border-warning/30 bg-warning-subtle px-4 py-3 text-sm font-medium"
        >
          {selectionError}
        </p>
      ) : null}

      <section
        aria-label="Customer messaging workspace"
        className={cn(
          "grid min-w-0 overflow-hidden rounded-card border border-border bg-card shadow-card",
          // Fill the usable viewport above the fixed mobile nav; keep a floor so
          // short viewports still show header + thread + composer together.
          "h-[calc(100dvh-var(--feasta-marketplace-header-height,7.25rem)-7.25rem)]",
          "min-h-[28rem]",
          "lg:h-[calc(100dvh-13rem)] lg:min-h-[36rem]",
          "lg:grid-cols-[minmax(18rem,0.85fr)_minmax(0,1.65fr)]",
        )}
      >
        <div className={cn(
          "min-h-0 min-w-0 flex-col border-border lg:flex lg:border-r",
          mobileConversationOpen ? "hidden" : "flex",
        )}>
          <div className="border-b border-border px-4 py-3.5 sm:px-5 sm:py-4">
            <h2 className="font-black">Conversations</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Provider discussions connected to your event requests.
            </p>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto" aria-busy={roomsLoading}>
            {roomsError ? (
              <div className="grid justify-items-center gap-3 px-5 py-12 text-center" role="alert">
                <p className="text-sm font-semibold text-destructive">{roomsError}</p>
                <Button
                  variant="secondary"
                  size="compact"
                  onClick={() => void loadRoomPage(
                    roomFilters,
                    roomCursorHistory,
                    roomPageNumber,
                  )}
                >
                  Try again
                </Button>
              </div>
            ) : roomPage.rooms.length === 0 ? (
              <EmptyConversations />
            ) : (
              <ul aria-label="Provider conversations" className="divide-y divide-border">
                {roomPage.rooms.map((room) => (
                  <li key={room.id}>
                    <ConversationButton
                      room={room}
                      selected={selectedRoom?.id === room.id}
                      loading={selectionLoading}
                      onSelect={() => void openConversation(room.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>

          {roomPage.rooms.length > 0 ? (
            <div className="border-t border-border p-3 sm:p-4">
              <CursorPagination
                previousCursor={previousRoomCursor}
                nextCursor={roomPage.nextCursor}
                loading={roomsLoading}
                pageLabel={formatPageLabel(roomPageNumber, roomPage.totalPages, {prefix: "Conversation page", hasMore: roomPage.hasMore})}
                onPrevious={(cursor) => {
                  const history = roomCursorHistory.slice(0, -1);
                  void loadRoomPage({
                    ...roomFilters,
                    cursor: cursor === FIRST_PAGE_CURSOR ? null : cursor,
                  }, history, Math.max(1, roomPageNumber - 1));
                }}
                onNext={(cursor) => {
                  void loadRoomPage(
                    {...roomFilters, cursor},
                    [
                      ...roomCursorHistory,
                      roomFilters.cursor ?? FIRST_PAGE_CURSOR,
                    ],
                    roomPageNumber + 1,
                  );
                }}
              />
            </div>
          ) : null}
        </div>

        <div className={cn(
          "min-h-0 min-w-0 flex-col",
          mobileConversationOpen ? "flex" : "hidden lg:flex",
        )}>
          {selectedRoom ? (
            <>
              <ConversationHeader
                room={selectedRoom}
                onBack={() => {
                  setMobileConversationOpen(false);
                  router.replace(pathname, {scroll: false});
                }}
              />
              <div
                role="note"
                className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-info-subtle/40 px-4 py-2 text-xs text-muted-foreground sm:px-6"
              >
                <p className="flex min-w-0 flex-1 items-start gap-2">
                  <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-info" />
                  <span>
                    Messages are for coordination only. Schedule, venue, or cancellation changes must be submitted through formal booking actions.
                  </span>
                </p>
                {selectedRoom.context.mainEventId ? (
                  <Link
                    href={`/customer/bookings/${encodeURIComponent(selectedRoom.context.mainEventId)}`}
                    className="inline-flex shrink-0 items-center gap-1 font-bold text-primary-strong underline-offset-2 hover:underline"
                  >
                    Open booking
                    <ExternalLink aria-hidden="true" className="size-3" />
                  </Link>
                ) : null}
              </div>
              <div
                ref={messageViewport}
                aria-label={`Messages with ${selectedRoom.context.providerBusinessName}`}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-muted/25 px-3 py-4 sm:px-6 sm:py-5"
              >
                <div className="mx-auto grid max-w-3xl gap-3 sm:gap-4">
                  {messagePage?.nextCursor ? (
                    <Button
                      variant="secondary"
                      size="compact"
                      className="mx-auto"
                      disabled={loadingOlder}
                      onClick={() => void loadOlderMessages()}
                    >
                      {loadingOlder ? "Loading older messages" : "Load older messages"}
                    </Button>
                  ) : null}
                  {messagesError ? (
                    <p role="alert" className="text-center text-sm font-semibold text-destructive">
                      {messagesError}
                    </p>
                  ) : null}
                  {messages.length === 0 ? (
                    <div className="grid justify-items-center gap-2 px-2 py-10 text-center sm:py-16">
                      <MessageSquareText aria-hidden="true" className="size-7 text-muted-foreground sm:size-8" />
                      <h3 className="font-black">No messages yet</h3>
                      <p className="max-w-xs text-sm text-muted-foreground">
                        Start the conversation when you need to clarify event details.
                      </p>
                    </div>
                  ) : (
                    <ol className="grid gap-3 sm:gap-4" aria-label="Conversation messages">
                      {messages.map((message) => (
                        <MessageBubble
                          key={message.id}
                          message={message}
                          providerName={selectedRoom.context.providerBusinessName}
                        />
                      ))}
                    </ol>
                  )}
                </div>
              </div>

              <div className="shrink-0 border-t border-border bg-card p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-5">
                {realtimeError ? (
                  <div
                    role="status"
                    className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning-subtle px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 break-words">{realtimeError}</span>
                    <Button
                      variant="ghost"
                      size="compact"
                      onClick={() => void refreshMessages()}
                    >
                      <RefreshCw aria-hidden="true" className="size-4" />
                      Refresh messages
                    </Button>
                  </div>
                ) : null}
                <MessageComposer
                  room={selectedRoom}
                  value={composer}
                  sending={sending}
                  sendStatus={sendStatus}
                  sendError={sendError}
                  onChange={(value) => {
                    setComposer(value);
                    setSendError(null);
                    setSendStatus(null);
                  }}
                  onSubmit={sendMessage}
                />
              </div>
            </>
          ) : (
            <div className="hidden min-h-full place-content-center justify-items-center gap-3 p-8 text-center lg:grid">
              <span className="inline-flex size-16 items-center justify-center rounded-full bg-secondary">
                <MessageSquareText aria-hidden="true" className="size-8 text-primary" />
              </span>
              <h2 className="text-xl font-black">Select a conversation</h2>
              <p className="max-w-md text-sm text-muted-foreground">
                Choose a provider conversation to review messages and event context.
              </p>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

function ConversationButton({
  room,
  selected,
  loading,
  onSelect,
}: {
  room: CustomerChatRoom;
  selected: boolean;
  loading: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      disabled={loading}
      aria-current={selected ? "true" : undefined}
      aria-label={`Open conversation with ${room.context.providerBusinessName}${
        room.unreadCount > 0 ? `, ${room.unreadCount} unread messages` : ""
      }`}
      className={cn(
        "grid w-full min-w-0 gap-3 px-4 py-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-5",
        selected ? "bg-primary/10" : "hover:bg-secondary/70",
      )}
      onClick={onSelect}
    >
      <span className="flex min-w-0 items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate font-bold">
            {room.context.providerBusinessName}
          </span>
          <span className="mt-1 block truncate text-xs font-medium text-muted-foreground">
            {eventSummary(room)}
          </span>
        </span>
        {room.unreadCount > 0 ? (
          <span
            aria-label={`${room.unreadCount} unread messages`}
            className="inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-primary px-2 py-1 text-xs font-black text-primary-foreground"
          >
            {room.unreadCount > 99 ? "99+" : room.unreadCount}
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 items-end justify-between gap-3">
        <span className={cn(
          "min-w-0 flex-1 truncate text-sm",
          room.unreadCount > 0
            ? "font-bold text-foreground"
            : "text-muted-foreground",
        )}>
          {room.lastMessage || "No messages yet"}
        </span>
        <time
          dateTime={room.lastMessageAt}
          className="shrink-0 text-xs font-medium text-muted-foreground"
        >
          {formatConversationTime(room.lastMessageAt)}
        </time>
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <Badge
          tone={room.canSendMessages ? "success" : "neutral"}
          className="max-w-44 text-xs"
        >
          {formatStatus(room.context.requestStatus)}
        </Badge>
        <span className="truncate text-xs text-muted-foreground">
          {room.context.serviceSummary}
        </span>
      </span>
    </button>
  );
}

function ConversationHeader({
  room,
  onBack,
}: {
  room: CustomerChatRoomDetail;
  onBack: () => void;
}) {
  return (
    <header className="flex min-w-0 items-start gap-2 border-b border-border px-3 py-3 sm:gap-3 sm:px-5 sm:py-4">
      <Button
        variant="ghost"
        size="icon"
        className="mt-0.5 size-9 shrink-0 lg:hidden"
        aria-label="Back to conversations"
        onClick={onBack}
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
      </Button>
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary sm:size-11">
        <Building2 aria-hidden="true" className="size-4 text-primary sm:size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-black sm:text-base">{room.context.providerBusinessName}</h2>
        <p className="mt-0.5 break-words text-xs leading-5 text-muted-foreground">
          <span>{eventSummary(room)}</span>
          {room.context.serviceSummary ? (
            <>
              <span aria-hidden="true" className="px-1.5">·</span>
              <span>{room.context.serviceSummary}</span>
            </>
          ) : null}
        </p>
      </div>
      <Badge
        tone={room.canSendMessages ? "success" : "neutral"}
        className="hidden shrink-0 sm:inline-flex"
      >
        {room.canSendMessages ? "Messaging available" : "Read only"}
      </Badge>
    </header>
  );
}

function MessageBubble({
  message,
  providerName,
}: {
  message: CustomerChatMessage;
  providerName: string;
}) {
  const customerMessage = message.sender === "customer";
  const senderLabel = customerMessage ? "You" : providerName;
  return (
    <li className={cn("flex", customerMessage ? "justify-end" : "justify-start")}>
      <article
        aria-label={`Message from ${senderLabel}`}
        className={cn(
          "max-w-[88%] rounded-2xl border px-4 py-3 shadow-sm sm:max-w-[75%]",
          customerMessage
            ? "border-primary/25 bg-primary text-primary-foreground"
            : "border-border bg-card text-foreground",
        )}
      >
        <p className={cn(
          "text-xs font-bold",
          customerMessage
            ? "text-primary-foreground/85"
            : "text-muted-foreground",
        )}>
          {senderLabel}
        </p>
        <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">
          {message.text}
        </p>
        <time
          dateTime={message.createdAt}
          className={cn(
            "mt-2 block text-right text-[0.6875rem]",
            customerMessage
              ? "text-primary-foreground/80"
              : "text-muted-foreground",
          )}
        >
          {formatMessageTime(message.createdAt)}
        </time>
      </article>
    </li>
  );
}

function MessageComposer({
  room,
  value,
  sending,
  sendStatus,
  sendError,
  onChange,
  onSubmit,
}: {
  room: CustomerChatRoomDetail;
  value: string;
  sending: boolean;
  sendStatus: string | null;
  sendError: string | null;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const normalizedLength = value.trim().length;
  const disabled = !room.canSendMessages;
  return (
    <form className="grid min-w-0 gap-1.5 sm:gap-2" onSubmit={onSubmit}>
      <label htmlFor="customer-chat-message" className="text-sm font-bold">
        Message provider
      </label>
      {disabled ? (
        <p id="customer-chat-lifecycle-message" className="text-sm text-muted-foreground">
          This conversation is read-only because messaging is no longer available for this event.
        </p>
      ) : null}
      <div className="flex min-w-0 items-end gap-2">
        <Textarea
          id="customer-chat-message"
          value={value}
          maxLength={CUSTOMER_CHAT_MESSAGE_MAX_LENGTH}
          rows={2}
          className="min-h-[3.5rem] flex-1 resize-none sm:min-h-20"
          placeholder="Write a message about the event…"
          disabled={disabled || sending}
          aria-describedby={disabled
            ? "customer-chat-lifecycle-message customer-chat-character-count"
            : "customer-chat-character-count"}
          onChange={(event) => onChange(event.target.value)}
        />
        <Button
          type="submit"
          size="icon"
          className="mb-0.5 size-10 shrink-0 sm:mb-1 sm:size-11"
          aria-label="Send message"
          disabled={
            disabled ||
            sending ||
            normalizedLength === 0 ||
            normalizedLength > CUSTOMER_CHAT_MESSAGE_MAX_LENGTH
          }
        >
          <Send aria-hidden="true" className="size-4" />
        </Button>
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs">
        <p id="customer-chat-character-count" className="text-muted-foreground">
          {value.length.toLocaleString("en-PH")} / {CUSTOMER_CHAT_MESSAGE_MAX_LENGTH.toLocaleString("en-PH")} characters
        </p>
        <p
          aria-live="polite"
          role="status"
          className={sendError ? "font-semibold text-destructive" : "text-muted-foreground"}
        >
          {sending ? "Sending message…" : sendError ?? sendStatus ?? ""}
        </p>
      </div>
    </form>
  );
}

function EmptyConversations() {
  return (
    <div className="grid justify-items-center gap-3 px-5 py-16 text-center">
      <span className="inline-flex size-14 items-center justify-center rounded-full bg-secondary">
        <MessageSquareText aria-hidden="true" className="size-7 text-muted-foreground" />
      </span>
      <h3 className="font-black">No conversations yet</h3>
      <p className="max-w-sm text-sm text-muted-foreground">
        Conversations appear after you open messaging from an eligible provider request.
      </p>
    </div>
  );
}

function eventSummary(room: CustomerChatRoom): string {
  const eventType = room.context.eventType
    ? formatStatus(room.context.eventType)
    : "FEASTA event";
  return room.context.eventDate
    ? `${eventType} · ${formatDate(room.context.eventDate, {dateStyle: "medium"})}`
    : eventType;
}

function formatStatus(value: string | null): string {
  if (!value) return "Status unavailable";
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/gu, (character) => character.toUpperCase());
}

function formatConversationTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  // Render from the message timestamp, never from the server/browser local day.
  return formatDate(value, {month: "short", day: "numeric", hour: "numeric", minute: "2-digit"});
}

function formatMessageTime(value: string): string {
  return formatDate(value, {dateStyle: "medium", timeStyle: "short"});
}

function compareCustomerChatRooms(
  left: CustomerChatRoom,
  right: CustomerChatRoom,
): number {
  const time = Date.parse(right.lastMessageAt) - Date.parse(left.lastMessageAt);
  if (time !== 0) return time;
  if (left.id === right.id) return 0;
  return left.id < right.id ? 1 : -1;
}

function formatDate(value: string, options: Intl.DateTimeFormatOptions): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Recently";
  return new Intl.DateTimeFormat("en-PH", {
    ...options,
    timeZone: "Asia/Manila",
  }).format(date);
}
