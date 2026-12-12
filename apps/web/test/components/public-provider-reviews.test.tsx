import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {Timestamp} from "firebase-admin/firestore";
import {act, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";
import userEvent from "@testing-library/user-event";

const mocks = vi.hoisted(() => ({
  records: new Map<string, Record<string, unknown>>(),
  candidates: [] as {id: string; data: () => Record<string, unknown>}[],
  where: vi.fn(), orderBy: vi.fn(), startAfter: vi.fn(), limit: vi.fn(), getAll: vi.fn(),
}));
vi.mock("@/lib/auth/session", () => ({requireApprovedProvider: vi.fn()}));
vi.mock("@/lib/firebase/admin", () => ({adminDb: {
  collection: (collection: string) => {
    const query = {
      doc: (id: string) => ({path: `${collection}/${id}`, get: async () => ({
        id, exists: mocks.records.has(`${collection}/${id}`), data: () => mocks.records.get(`${collection}/${id}`),
      })}),
      where: (...args: unknown[]) => {mocks.where(...args); return query;},
      orderBy: (...args: unknown[]) => {mocks.orderBy(...args); return query;},
      startAfter: (...args: unknown[]) => {mocks.startAfter(...args); return query;},
      limit: (...args: unknown[]) => {mocks.limit(...args); return query;},
      get: async () => ({docs: mocks.candidates}),
    };
    return query;
  },
  getAll: async (...refs: {path: string}[]) => {
    mocks.getAll(...refs);
    return refs.map(({path}) => ({id: path.split("/")[1], exists: mocks.records.has(path), data: () => mocks.records.get(path)}));
  },
}}));
vi.mock("@/app/customer/favorites/actions", () => ({setProviderFavoriteAction: vi.fn()}));

import {getPublicReviewPage, decodePublicReviewCursor, safePublicReviewerAvatarUrl} from "@/lib/customer/providers/public-review-service";
import {publicReviewSummary} from "@/lib/customer/providers/public-review-summary";
import {ProviderPublicReviews} from "@/components/customer/providers/provider-public-reviews";
import {ProviderLogoCard} from "@/components/customer/providers/provider-logo-card";
import {ProviderCard} from "@/components/customer/providers/provider-card";
import {ProviderProfile} from "@/components/customer/providers/provider-profile";
import {normalizePublicProvider} from "@/lib/customer/providers/provider-normalization";

const provider = {ownerId: "owner", businessName: "Real Events", providerServiceType: "addon",
  verificationStatus: "approved", publiclyVisible: true, isActive: true};
const owner = {role: "provider", providerId: "provider", accountStatus: "active"};
const counters = {canonicalReviewCount: 3, canonicalRatingTotal: 13, canonicalRatingDistribution: {1: 0, 2: 0, 3: 1, 4: 0, 5: 2}};
const reviewId = `review_${createHash("sha256").update("request\u0000customer").digest("hex")}`;
function review(overrides: Record<string, unknown> = {}) {
  return {providerId: "provider", customerId: "customer", mainEventId: "event", providerRequestId: "request",
    schemaVersion: 2, relationshipVersion: "provider_request_v1", rating: 5, comment: "Excellent service.",
    isVisible: true, isDeleted: false, moderationStatus: "published", createdAt: new Timestamp(1700000000, 123456789),
    providerReply: "Thank you!", providerReplyAt: Timestamp.fromMillis(1700000001000),
    customerEmail: "private@example.test", customerFirstName: "Private", ...overrides};
}
function candidate(data = review(), id = reviewId) {return {id, data: () => data};}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.records.clear();
  mocks.records.set("providers/provider", {...provider, ...counters});
  mocks.records.set("users/owner", owner);
  mocks.records.set("users/customer", {
    role: "customer",
    firstName: "Maria",
    lastName: "Santos",
    email: "private@example.test",
    phoneNumber: "+639171234567",
    profileImageUrl: "https://lh3.googleusercontent.com/a/maria-avatar=s96-c",
  });
  mocks.records.set("providerRequests/request", {providerId: "provider", customerId: "customer", mainEventId: "event", status: "completed"});
  mocks.records.set("mainEvents/event", {customerId: "customer", status: "completed", providerRequestIds: ["request"], eventType: "wedding", eventDate: Timestamp.fromMillis(1600000000000)});
  mocks.candidates = [candidate()];
});

describe("public provider review projection", () => {
  it("uses validated canonical aggregates, including no-review providers", () => {
    expect(publicReviewSummary({})).toEqual({totalReviews: 0, averageRating: null, ratingDistribution: {1: 0, 2: 0, 3: 0, 4: 0, 5: 0}});
    expect(publicReviewSummary(counters)).toEqual({totalReviews: 3, averageRating: 4.33, ratingDistribution: counters.canonicalRatingDistribution});
  });
  it.each([
    {canonicalReviewCount: -1}, {canonicalRatingTotal: 12}, {canonicalReviewCount: 4},
    {canonicalReviewCount: 3.5}, {canonicalReviewCount: null},
    {canonicalRatingDistribution: {1: 0, 2: 0, 3: 1, 4: 0, 5: "2"}},
    {canonicalRatingDistribution: {1: 0, 2: 0, 3: 1, 4: 0}},
  ])("rejects corrupt aggregates %j", (changes) => {
    expect(publicReviewSummary({...counters, ...changes})).toBeNull();
  });
  it("does not mistake malformed present fields for a zero-review provider", () => {
    expect(publicReviewSummary({canonicalReviewCount: null, canonicalRatingTotal: null, canonicalRatingDistribution: null})).toBeNull();
  });
  it("projects verified canonical reviews with safe customer profile identity and no private PII", async () => {
    const page = await getPublicReviewPage("provider");
    expect(page?.reviews).toEqual([{
      id: reviewId,
      rating: 5,
      comment: "Excellent service.",
      createdAt: "2023-11-14T22:13:20.123Z",
      providerReply: "Thank you!",
      reviewerName: "Maria Santos",
      reviewerAvatarUrl: "https://lh3.googleusercontent.com/a/maria-avatar=s96-c",
    }]);
    expect(JSON.stringify(page)).not.toMatch(/private@example|\+63917|customerId|mainEventId|providerRequestId|request|event/);
    expect(mocks.limit).toHaveBeenCalledWith(6);
  });
  it("falls back to customers profile, review name snapshot, or Verified customer safely", async () => {
    mocks.records.set("users/customer", {
      role: "customer",
      firstName: "Customer",
      lastName: "",
      profileImageUrl: null,
    });
    mocks.records.set("customers/customer", {
      firstName: "Gabriel",
      lastName: "Cruz",
      profileImageUrl: "https://firebasestorage.googleapis.com/v0/b/feasta/o/users%2Fcustomer%2Fprofile%2Favatar.jpg?alt=media",
    });
    const fromCustomerDoc = await getPublicReviewPage("provider");
    expect(fromCustomerDoc?.reviews[0]?.reviewerName).toBe("Gabriel Cruz");
    expect(fromCustomerDoc?.reviews[0]?.reviewerAvatarUrl).toBe(
      "https://firebasestorage.googleapis.com/v0/b/feasta/o/users%2Fcustomer%2Fprofile%2Favatar.jpg?alt=media",
    );

    mocks.records.delete("users/customer");
    mocks.records.delete("customers/customer");
    mocks.candidates = [candidate(review({customerFirstName: "user@example.com", customerLastName: ""}))];
    const emailGuard = await getPublicReviewPage("provider");
    expect(emailGuard?.reviews[0]?.reviewerName).toBe("Verified customer");
    expect(emailGuard?.reviews[0]?.reviewerAvatarUrl).toBeNull();

    mocks.records.set("users/customer", {
      role: "customer",
      firstName: "Deleted",
      lastName: "Account",
      isDeleted: true,
      profileImageUrl: "https://lh3.googleusercontent.com/a/deleted=s96-c",
    });
    mocks.candidates = [candidate(review({customerFirstName: "Deleted", customerLastName: "Account"}))];
    const deletedAccount = await getPublicReviewPage("provider");
    expect(deletedAccount?.reviews[0]?.reviewerName).toBe("Verified customer");
    expect(deletedAccount?.reviews[0]?.reviewerAvatarUrl).toBeNull();
  });
  it("validates public reviewer avatar URLs strictly", () => {
    expect(safePublicReviewerAvatarUrl("https://lh3.googleusercontent.com/a/photo=s96-c")).toBe("https://lh3.googleusercontent.com/a/photo=s96-c");
    expect(safePublicReviewerAvatarUrl("https://firebasestorage.googleapis.com/v0/b/feasta/o/avatar.jpg?alt=media")).toBe("https://firebasestorage.googleapis.com/v0/b/feasta/o/avatar.jpg?alt=media");
    expect(safePublicReviewerAvatarUrl("https://res.cloudinary.com/demo/image/upload/v1/avatar.png")).toBe("https://res.cloudinary.com/demo/image/upload/v1/avatar.png");
    for (const untrusted of [
      "",
      null,
      "http://lh3.googleusercontent.com/a/photo",
      "javascript:alert(1)",
      "https://evil.example/tracker.png",
      "https://user:pass@res.cloudinary.com/a.png",
    ]) {
      expect(safePublicReviewerAvatarUrl(untrusted)).toBeNull();
    }
  });
  it("returns an empty bounded page when no reviews exist", async () => {
    mocks.candidates = [];
    expect(await getPublicReviewPage("provider")).toEqual({reviews: [], nextCursor: null});
  });
  it("returns multiple genuine reviews after validating each booking", async () => {
    const secondId = `review_${createHash("sha256").update("request-two\u0000customer").digest("hex")}`;
    mocks.records.set("providerRequests/request-two", {providerId: "provider", customerId: "customer", mainEventId: "event", status: "completed"});
    mocks.records.set("mainEvents/event", {...mocks.records.get("mainEvents/event"), providerRequestIds: ["request", "request-two"]});
    mocks.candidates = [candidate(), candidate(review({providerRequestId: "request-two", rating: 3}), secondId)];
    expect((await getPublicReviewPage("provider"))?.reviews.map((item) => item.rating)).toEqual([5, 3]);
  });
  it.each([
    {moderationStatus: "hidden"}, {moderationStatus: "pending"}, {isVisible: false}, {isDeleted: true},
    {rating: 0}, {rating: 6}, {rating: "5"}, {rating: 4.5}, {comment: "  "}, {comment: 42},
    {providerId: "other"}, {customerId: "other"}, {providerRequestId: null}, {mainEventId: "other"},
    {schemaVersion: 1}, {relationshipVersion: "other"}, {createdAt: "bad"},
    {providerReply: 123}, {providerReplyAt: "invalid"},
  ])("excludes invalid review %j", async (changes) => {
    mocks.candidates = [candidate(review(changes))];
    expect((await getPublicReviewPage("provider"))?.reviews).toEqual([]);
  });
  it("rejects noncanonical review identities and legacy reviews", async () => {
    mocks.candidates = [candidate(review(), "unrelated")];
    expect((await getPublicReviewPage("provider"))?.reviews).toEqual([]);
    const legacy = review(); delete (legacy as Record<string, unknown>).providerRequestId;
    mocks.candidates = [candidate(legacy)];
    expect((await getPublicReviewPage("provider"))?.reviews).toEqual([]);
  });
  it.each([
    ["providerRequests/request", {providerId: "other"}],
    ["providerRequests/request", {customerId: "other"}],
    ["providerRequests/request", {mainEventId: "other"}],
    ["providerRequests/request", {providerRequestId: "other"}],
    ["providerRequests/request", {status: "accepted"}],
    ["mainEvents/event", {customerId: "other"}],
    ["mainEvents/event", {status: "in_progress"}],
    ["mainEvents/event", {providerRequestIds: []}],
  ] as const)("rejects invalid booking relationship %s %j", async (path, changes) => {
    mocks.records.set(path, {...mocks.records.get(path), ...changes});
    expect((await getPublicReviewPage("provider"))?.reviews).toEqual([]);
  });
  it.each(["providerRequests/request", "mainEvents/event"])("requires relationship document %s", async (path) => {
    mocks.records.delete(path);
    expect((await getPublicReviewPage("provider"))?.reviews).toEqual([]);
  });
  it.each([{verificationStatus: "pending"}, {isSuspended: true}, {publiclyVisible: false}, {isActive: false}])("denies nonpublic providers %j", async (changes) => {
    mocks.records.set("providers/provider", {...provider, ...changes});
    expect(await getPublicReviewPage("provider")).toBeNull();
    expect(mocks.limit).not.toHaveBeenCalled();
  });
  it("checks the active owner before reading reviews", async () => {
    mocks.records.set("users/owner", {...owner, isBlocked: true});
    expect(await getPublicReviewPage("provider")).toBeNull();
    expect(mocks.limit).not.toHaveBeenCalled();
  });
  it("advances bounded scans through excluded candidates with exact timestamp precision", async () => {
    mocks.candidates = Array.from({length: 6}, (_, index) => candidate(review({isVisible: false}), `review_${index}`));
    const first = await getPublicReviewPage("provider");
    expect(first?.reviews).toEqual([]);
    const cursor = first!.nextCursor!;
    expect(decodePublicReviewCursor(cursor, "provider")).toEqual({providerId: "provider", id: "review_4", seconds: 1700000000, nanoseconds: 123456789});
    await getPublicReviewPage("provider", cursor);
    expect(mocks.startAfter).toHaveBeenCalledWith(new Timestamp(1700000000, 123456789), "review_4");
    expect(() => decodePublicReviewCursor(cursor, "other")).toThrow();
  });
  it.each([-1, 1000000000, 1.5])("rejects invalid cursor nanoseconds %s", (nanoseconds) => {
    const cursor = Buffer.from(JSON.stringify({providerId: "provider", id: "review", seconds: 1700000000, nanoseconds})).toString("base64url");
    expect(() => decodePublicReviewCursor(cursor, "provider")).toThrow();
  });
  it.each(["!", "e30", "a".repeat(1001), Buffer.from(JSON.stringify({providerId: "provider", id: "x/y", seconds: 1, nanoseconds: 0})).toString("base64url")])("rejects malformed cursors", (cursor) => {
    expect(() => decodePublicReviewCursor(cursor, "provider")).toThrow();
  });
  it("uses an existing index without a new moderation index requirement", () => {
    const indexes = JSON.parse(readFileSync("../../firebase/firestore.indexes.json", "utf8")).indexes;
    expect(indexes.some((index: {collectionGroup: string; fields: {fieldPath: string}[]}) => index.collectionGroup === "reviews" && index.fields.map((field) => field.fieldPath).join(",") === "providerId,isDeleted,createdAt,__name__")).toBe(true);
  });
});

describe("public ratings presentation", () => {
  it.each([ProviderLogoCard, ProviderCard])("places genuine ratings directly below the provider name", (Card) => {
    const normalized = normalizePublicProvider("provider", {...provider, ...counters}, owner)!;
    render(<Card provider={normalized} />);
    const heading = screen.getByRole("heading", {name: "Real Events"});
    expect(heading.nextElementSibling).toHaveTextContent("4.3(3 reviews)");
    expect(screen.getByLabelText("4.33 out of 5 stars")).toBeVisible();
  });
  it("shows no reviews without a zero star rating", () => {
    render(<ProviderLogoCard provider={normalizePublicProvider("provider", provider, owner)!} />);
    expect(screen.getByText("No reviews yet")).toBeVisible();
    expect(screen.queryByText("0.0")).not.toBeInTheDocument();
  });
  it("shows unavailable ratings for invalid aggregates", () => {
    render(<ProviderLogoCard provider={normalizePublicProvider("provider", {...provider, canonicalReviewCount: null}, owner)!} />);
    expect(screen.getByText("Ratings unavailable")).toBeVisible();
  });
  it("places the profile anchor before location and opens the review section before planning", () => {
    render(<ProviderProfile detail={{provider: {...normalizePublicProvider("provider", {...provider, ...counters}, owner)!, location: "Ormoc"}, packages: []}} />);
    const anchor = screen.getByRole("link", {name: "Read reviews"});
    expect(anchor).toHaveAttribute("href", "#provider-reviews");
    expect(anchor.compareDocumentPosition(screen.getByText("Ormoc")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(anchor);
    const section = screen.getByRole("region", {name: "Ratings & Reviews"});
    expect(section.id).toBe("provider-reviews");
    expect(section.compareDocumentPosition(screen.getByRole("heading", {name: "Found something that fits your celebration?"})) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("shows compact summary counts and gold distribution without redundant text", async () => {
    const page = await getPublicReviewPage("provider");
    render(<ProviderPublicReviews providerId="provider" summary={publicReviewSummary(counters)} initialPage={page} />);
    expect(screen.getByLabelText("4.33 out of 5 stars")).toBeVisible();
    expect(screen.getByText("(3 reviews)")).toBeVisible();
    expect(screen.queryByText("4.3 out of 5")).not.toBeInTheDocument();
    const meter = screen.getByRole("meter", {name: "5 star reviews"});
    expect(meter).toHaveAttribute("aria-valuenow", "2");
    expect(meter).toHaveAttribute("aria-valuemax", "3");
    expect(meter.firstElementChild).toHaveClass("bg-[#F5B301]");
    expect(meter.firstElementChild).toHaveStyle({width: `${2 / 3 * 100}%`});
    expect(screen.queryByText("Thank you!")).not.toBeInTheDocument();
    expect(screen.getByText("Maria Santos")).toBeVisible();
    const avatar = screen.getByAltText("Maria Santos profile photo");
    expect(avatar).toHaveAttribute("src", "https://lh3.googleusercontent.com/a/maria-avatar=s96-c");
    fireEvent.error(avatar);
    expect(screen.getByText("MS")).toBeVisible();
    fireEvent.click(screen.getByRole("button", {name: /Read more/}));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Maria Santos")).toBeVisible();
    expect(within(dialog).getByText("Thank you!")).toBeVisible();
  });

  it("shows neutral empty states without fabricated stars or navigation", () => {
    render(<ProviderPublicReviews providerId="provider" summary={publicReviewSummary({})} initialPage={{reviews: [], nextCursor: null}} />);
    expect(screen.getByText("No customer reviews yet.")).toBeVisible();
    expect(screen.getByText("No reviews yet")).toBeVisible();
    expect(screen.queryByRole("meter")).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  function reviews(start: number, count: number) {
    return Array.from({length: count}, (_, index) => ({id: `review-${start + index}`, rating: 5,
      comment: `Full review ${start + index}. ${"Long comment with details. ".repeat(30)}`,
      createdAt: new Date(Date.UTC(2026, 0, 31) - (start + index) * 86400000).toISOString(),
      providerReply: `Reply ${start + index}`,
      reviewerName: `Reviewer ${start + index}`,
      reviewerAvatarUrl: null}));
  }
  function response(page: {reviews: ReturnType<typeof reviews>; nextCursor: string | null}) {
    return {ok: true, json: async () => page} as Response;
  }

  it.each([1, 3])("shows %i compact previews with full comments and replies accessible", async (count) => {
    const user = userEvent.setup();
    const items = reviews(1, count);
    render(<ProviderPublicReviews providerId="provider" initialPage={{reviews: items, nextCursor: null}} />);
    const previews = screen.getByLabelText("Recent review previews");
    expect(within(previews).getAllByRole("article")).toHaveLength(count);
    expect(within(previews).getByText(items[0].comment.trim())).toHaveClass("line-clamp-2");
    expect(screen.queryByRole("button", {name: "View all reviews"})).not.toBeInTheDocument();
    await user.click(within(previews).getAllByRole("button", {name: /Read more/})[0]);
    const dialog = screen.getByRole("dialog", {name: "All reviews"});
    expect(within(dialog).getAllByRole("article")).toHaveLength(count);
    expect(within(dialog).getByText(items[0].comment.trim())).not.toHaveClass("line-clamp-2");
    expect(within(dialog).getByText("Reply 1")).toBeVisible();
    expect(within(dialog).queryByRole("button", {name: "Next"})).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", {name: "Previous"})).not.toBeInTheDocument();
  });

  function scrollNearBottom(list: HTMLElement, top = 800) {
    Object.defineProperties(list, {
      scrollHeight: {configurable: true, value: 1500},
      clientHeight: {configurable: true, value: 500},
      scrollTop: {configurable: true, writable: true, value: top},
    });
    fireEvent.scroll(list);
  }

  it("appends thirteen reviews in server order only after scrolling near the bottom", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(response({reviews: reviews(6, 5), nextCursor: "cursor-10"}))
      .mockResolvedValueOnce(response({reviews: reviews(11, 3), nextCursor: null}));
    render(<ProviderPublicReviews providerId="provider" summary={{totalReviews: 13, averageRating: 5, ratingDistribution: {1: 0, 2: 0, 3: 0, 4: 0, 5: 13}}} initialPage={{reviews: reviews(1, 5), nextCursor: "cursor-5"}} />);
    await user.click(screen.getByRole("button", {name: "View all reviews"}));
    const dialog = screen.getByRole("dialog", {name: "All reviews"});
    const list = within(dialog).getByLabelText("Review list");
    const firstArticle = within(dialog).getAllByRole("article")[0];
    expect(fetchMock).not.toHaveBeenCalled();
    expect(within(dialog).getAllByRole("article")).toHaveLength(5);
    expect(within(dialog).queryByRole("button", {name: "Next"})).not.toBeInTheDocument();
    expect(within(dialog).queryByRole("button", {name: "Previous"})).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/Page \d|per page/)).not.toBeInTheDocument();
    scrollNearBottom(list, 10);
    expect(fetchMock).not.toHaveBeenCalled();
    list.focus();
    scrollNearBottom(list);
    await waitFor(() => expect(within(dialog).getAllByRole("article")).toHaveLength(10));
    expect(list.scrollTop).toBe(800);
    expect(list).toHaveFocus();
    expect(within(dialog).getAllByRole("article")[0]).toBe(firstArticle);
    scrollNearBottom(list, 900);
    await waitFor(() => expect(within(dialog).getAllByRole("article")).toHaveLength(13));
    expect(within(dialog).getAllByRole("article").map((article) => article.dataset.reviewId)).toEqual(Array.from({length: 13}, (_, index) => `review-${index + 1}`));
    expect(within(dialog).getByRole("status")).toHaveTextContent("All reviews loaded");
    expect(within(dialog).queryByRole("button", {name: "Load more reviews"})).not.toBeInTheDocument();
    scrollNearBottom(list, 950);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/customer/providers/provider/reviews?cursor=cursor-5",
      "/customer/providers/provider/reviews?cursor=cursor-10",
    ]);
    expect(fetchMock.mock.calls[0][1]).toEqual({cache: "no-store", signal: expect.any(AbortSignal)});
    await user.keyboard("{Escape}");
    expect(within(screen.getByLabelText("Recent review previews")).getAllByRole("article")).toHaveLength(3);
    expect(screen.getByText("(13 reviews)")).toBeVisible();
    expect(screen.getByRole("meter", {name: "5 star reviews"})).toHaveAttribute("aria-valuenow", "13");
  });

  it("prevents overlapping requests and appends each review id only once", async () => {
    const user = userEvent.setup();
    let finish: (value: Response) => void = () => {};
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementationOnce(() => new Promise<Response>((resolve) => {finish = resolve;}));
    render(<ProviderPublicReviews providerId="provider" initialPage={{reviews: reviews(1, 5), nextCursor: "cursor"}} />);
    await user.click(screen.getByRole("button", {name: "View all reviews"}));
    const dialog = screen.getByRole("dialog");
    const list = within(dialog).getByLabelText("Review list");
    scrollNearBottom(list);
    scrollNearBottom(list, 801);
    scrollNearBottom(list, 802);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole("status")).toHaveTextContent("Loading reviews");
    expect(within(dialog).getByRole("button", {name: "Load more reviews"})).toBeDisabled();
    finish(response({reviews: [...reviews(5, 2), ...reviews(6, 2)], nextCursor: null}));
    await waitFor(() => expect(within(dialog).getAllByRole("article")).toHaveLength(7));
    expect(within(dialog).getAllByRole("article").map((article) => article.dataset.reviewId)).toEqual(Array.from({length: 7}, (_, index) => `review-${index + 1}`));
    scrollNearBottom(list, 900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("preserves reviews on error, retries the same cursor, and pauses safely after empty batches", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(response({reviews: [], nextCursor: "empty-cursor"}))
      .mockResolvedValueOnce(response({reviews: reviews(6, 1), nextCursor: null}));
    render(<ProviderPublicReviews providerId="provider" initialPage={{reviews: reviews(1, 1), nextCursor: "cursor"}} />);
    await user.click(screen.getByRole("button", {name: "View all reviews"}));
    const dialog = screen.getByRole("dialog");
    const list = within(dialog).getByLabelText("Review list");
    scrollNearBottom(list);
    expect(await within(dialog).findByRole("alert")).toBeVisible();
    expect(within(dialog).getByText("Reply 1")).toBeVisible();
    expect(list).toHaveAttribute("aria-busy", "false");
    scrollNearBottom(list, 850);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.click(within(dialog).getByRole("button", {name: "Retry"}));
    await waitFor(() => expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument());
    expect(within(dialog).getAllByRole("article")).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(within(dialog).getByText("Reply 1")).toBeVisible();
    await user.click(within(dialog).getByRole("button", {name: "Load more reviews"}));
    expect(await within(dialog).findByText("Reply 6")).toBeVisible();
    expect(within(dialog).getAllByRole("article")).toHaveLength(2);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/customer/providers/provider/reviews?cursor=cursor",
      "/customer/providers/provider/reviews?cursor=cursor",
      "/customer/providers/provider/reviews?cursor=empty-cursor",
    ]);
  });

  it("turns a stalled request into a retryable error instead of permanent loading", async () => {
    const timeoutSpy = vi.spyOn(globalThis, "setTimeout");
    try {
      const user = userEvent.setup();
      vi.spyOn(globalThis, "fetch").mockImplementationOnce((_url, options) => new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), {once: true});
      }));
      render(<ProviderPublicReviews providerId="provider" initialPage={{reviews: reviews(1, 1), nextCursor: "cursor"}} />);
      await user.click(screen.getByRole("button", {name: "View all reviews"}));
      const dialog = screen.getByRole("dialog");
      const list = within(dialog).getByLabelText("Review list");
      scrollNearBottom(list);
      expect(list).toHaveAttribute("aria-busy", "true");
      const expire = timeoutSpy.mock.calls.find(([, delay]) => delay === 20_000)?.[0];
      expect(expire).toBeTypeOf("function");
      await act(async () => {if (typeof expire === "function") expire();});
      expect(within(dialog).getByRole("alert")).toBeVisible();
      expect(within(dialog).getByRole("button", {name: "Retry"})).toBeEnabled();
      expect(list).toHaveAttribute("aria-busy", "false");
      expect(within(dialog).getByText("Reply 1")).toBeVisible();
    } finally {
      timeoutSpy.mockRestore();
    }
  });

  it("supports a keyboard fallback through empty batches without automatic observation", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(response({reviews: [], nextCursor: "after-empty"}))
      .mockResolvedValueOnce(response({reviews: reviews(1, 1), nextCursor: null}));
    render(<ProviderPublicReviews providerId="provider" initialPage={{reviews: [], nextCursor: "first"}} />);
    await user.click(screen.getByRole("button", {name: "View all reviews"}));
    const dialog = screen.getByRole("dialog");
    expect(fetchMock).not.toHaveBeenCalled();
    const fallback = within(dialog).getByRole("button", {name: "Load more reviews"});
    fallback.focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(fallback).toBeEnabled());
    expect(within(dialog).getByText("No published reviews in this batch. Load more to continue.")).toBeVisible();
    await user.keyboard("{Enter}");
    expect(await within(dialog).findByText("Reply 1")).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(within(dialog).getByLabelText("Review list")).toHaveFocus();
  });

  it("stops repeated cursor responses from creating a request cycle", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response({reviews: [], nextCursor: "same"}));
    render(<ProviderPublicReviews providerId="provider" initialPage={{reviews: reviews(1, 1), nextCursor: "same"}} />);
    await user.click(screen.getByRole("button", {name: "View all reviews"}));
    const dialog = screen.getByRole("dialog");
    const list = within(dialog).getByLabelText("Review list");
    scrollNearBottom(list);
    await waitFor(() => expect(within(dialog).getByRole("status")).toHaveTextContent("All reviews loaded"));
    scrollNearBottom(list, 900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("loads missing initial reviews with retry and a neutral empty state", async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({ok: false} as Response)
      .mockResolvedValueOnce(response({reviews: [], nextCursor: null}));
    render(<ProviderPublicReviews providerId="provider" />);
    await user.click(screen.getByRole("button", {name: "View all reviews"}));
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByRole("alert")).toBeVisible();
    await user.click(within(dialog).getByRole("button", {name: "Retry"}));
    expect(await within(dialog).findByText("No customer reviews yet.")).toBeVisible();
    expect(within(dialog).getByLabelText("Review list")).toHaveAttribute("aria-busy", "false");
  });

  it("supports keyboard opening, traps focus, closes with Escape, and restores each opener", async () => {
    const user = userEvent.setup();
    render(<ProviderPublicReviews providerId="provider" initialPage={{reviews: reviews(1, 5), nextCursor: null}} />);
    const opener = screen.getByRole("button", {name: "View all reviews"});
    opener.focus();
    await user.keyboard("{Enter}");
    const dialog = screen.getByRole("dialog", {name: "All reviews"});
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true));
    const close = within(dialog).getByRole("button", {name: "Close dialog"});
    close.focus();
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.tab({shift: true});
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
    const readMore = screen.getAllByRole("button", {name: /Read more/})[1];
    await user.click(readMore);
    expect(within(screen.getByRole("dialog")).getAllByRole("article")[1]).toHaveFocus();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", {name: "Close dialog"}));
    expect(readMore).toHaveFocus();
  });

  it("aborts on close, ignores stale responses, and can load again after reopening", async () => {
    const user = userEvent.setup();
    let finish: (value: Response) => void = () => {};
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => new Promise<Response>((resolve) => {finish = resolve;}))
      .mockResolvedValueOnce(response({reviews: reviews(6, 1), nextCursor: null}));
    render(<ProviderPublicReviews providerId="provider" initialPage={{reviews: reviews(1, 5), nextCursor: "cursor"}} />);
    const opener = screen.getByRole("button", {name: "View all reviews"});
    await user.click(opener);
    scrollNearBottom(within(screen.getByRole("dialog")).getByLabelText("Review list"));
    await user.keyboard("{Escape}");
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await user.click(opener);
    finish(response({reviews: reviews(99, 1), nextCursor: null}));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getAllByRole("article")).toHaveLength(5);
    expect(within(dialog).getByText("Reply 1")).toBeVisible();
    expect(within(dialog).queryByText("Reply 6")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("status")).toHaveTextContent("5 reviews loaded");
    expect(within(dialog).getByRole("button", {name: "Load more reviews"})).toBeEnabled();
    scrollNearBottom(within(dialog).getByLabelText("Review list"));
    expect(await within(dialog).findByText("Reply 6")).toBeVisible();
    expect(within(dialog).queryByText("Reply 99")).not.toBeInTheDocument();
    expect(within(dialog).getAllByRole("article")).toHaveLength(6);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("cancels pending requests and discards loaded state when providers change", async () => {
    const user = userEvent.setup();
    let finish: (value: Response) => void = () => {};
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockImplementationOnce(() => new Promise<Response>((resolve) => {finish = resolve;}))
      .mockResolvedValueOnce(response({reviews: reviews(20, 1), nextCursor: null}));
    const {rerender} = render(<ProviderPublicReviews providerId="provider" initialPage={{reviews: reviews(1, 5), nextCursor: "old"}} />);
    await user.click(screen.getByRole("button", {name: "View all reviews"}));
    scrollNearBottom(within(screen.getByRole("dialog")).getByLabelText("Review list"));
    rerender(<ProviderPublicReviews providerId="another-provider" initialPage={{reviews: reviews(10, 1), nextCursor: "new"}} />);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", {name: "View all reviews"}));
    finish(response({reviews: reviews(99, 1), nextCursor: null}));
    const dialog = screen.getByRole("dialog");
    scrollNearBottom(within(dialog).getByLabelText("Review list"));
    expect(await within(dialog).findByText("Reply 20")).toBeVisible();
    expect(within(dialog).getByText("Reply 10")).toBeVisible();
    expect(within(dialog).queryByText("Reply 99")).not.toBeInTheDocument();
    expect(within(dialog).queryByText("Reply 1")).not.toBeInTheDocument();
    expect(fetchMock.mock.calls[1][0]).toBe("/customer/providers/another-provider/reviews?cursor=new");
  });

});
