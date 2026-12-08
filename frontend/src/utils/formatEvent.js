export const EVENT_CATEGORIES = [
  {
    key: "Music",
    label: "Music",
    tagline: "Acoustic nights, live bands, and open-air concerts",
    image: "/images/cat-music.jpg",
  },
  {
    key: "Technology",
    label: "Technology",
    tagline: "Hackathons, maker expos, and engineering summits",
    image: "/images/cat-technology.jpg",
  },
  {
    key: "Sports",
    label: "Sports",
    tagline: "Night stadium classics, tournaments, and athletics",
    image: "/images/cat-sports.jpg",
  },
  {
    key: "Education",
    label: "Education",
    tagline: "Design sprints, career workshops, and studio labs",
    image: "/images/cat-education.jpg",
  },
  {
    key: "Cultural",
    label: "Cultural",
    tagline: "Heritage showcases, evening courtyards, and arts",
    image: "/images/cat-cultural.jpg",
  },
  {
    key: "Entertainment",
    label: "Entertainment",
    tagline: "Outdoor cinema, theatre, and headline performances",
    image: "/images/cat-entertainment.jpg",
  },
];

const BANNER_IMAGES = [
  "/images/cat-technology.jpg",
  "/images/cat-music.jpg",
  "/images/cat-education.jpg",
  "/images/cat-cultural.jpg",
  "/images/cat-sports.jpg",
  "/images/cat-entertainment.jpg",
];

/**
 * Formats an ISO date string into a readable date and time.
 */
export function formatEventDate(dateValue) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) {
    return "Date TBA";
  }

  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/**
 * Formats numeric ticket price (0 displays as "Free").
 */
export function formatTicketPrice(ticketPrice) {
  const amount = Number(ticketPrice);
  if (!Number.isFinite(amount) || amount <= 0) {
    return "Free";
  }
  return `$${amount.toFixed(2)}`;
}

/**
 * Derives a display category label from existing event metadata
 * (the backend schema does not store a dedicated category field).
 */
export function getEventCategory(eventOrId) {
  if (!eventOrId || typeof eventOrId !== "object") {
    return "Campus Event";
  }
  const text = `${eventOrId.title || ""} ${eventOrId.description || ""}`.toLowerCase();
  if (/(acoustic|music|concert|band|symphony|jazz|festival)/.test(text)) {
    return "Music";
  }
  if (/(hackathon|robotics|maker|tech|ai |software|coding|summit|arduino)/.test(text)) {
    return "Technology";
  }
  if (/(sport|athletic|marathon|match|tournament|stadium|championship)/.test(text)) {
    return "Sports";
  }
  if (/(workshop|sprint|seminar|career|study|lecture|ui\/ux|design|lab)/.test(text)) {
    return "Education";
  }
  if (/(cultural|heritage|lantern|art|exhibition|tradition)/.test(text)) {
    return "Cultural";
  }
  if (/(film|cinema|theatre|comedy|show|screening|performance)/.test(text)) {
    return "Entertainment";
  }
  return "Campus Event";
}

/**
 * Assigns an editorial photographic asset matching the event's inferred category
 * or database ID, ensuring reliable local asset loading.
 */
export function getEventBannerImage(eventOrId) {
  if (eventOrId && typeof eventOrId === "object") {
    const category = getEventCategory(eventOrId);
    const match = EVENT_CATEGORIES.find((cat) => cat.key === category);
    if (match) {
      return match.image;
    }
    const index = Math.abs(Number(eventOrId.id) || 0) % BANNER_IMAGES.length;
    return BANNER_IMAGES[index];
  }

  const index = Math.abs(Number(eventOrId) || 0) % BANNER_IMAGES.length;
  return BANNER_IMAGES[index];
}
