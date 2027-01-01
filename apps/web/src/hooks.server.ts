import type { HandleServerError } from "@sveltejs/kit/hooks";

// Log only the route template. Exceptions can contain SQL parameters or provider credentials.
export const handleError: HandleServerError = ({ event }) => {
  console.error("Request failed", event.route.id);
  return { message: "Request failed. Please try again." };
};
