import type { HandleServerError } from "@sveltejs/kit/hooks";

// Adapter defaults may print database exceptions with bound values.
export const handleError: HandleServerError = ({ event, error }) => {
  if (
    !event.route.id?.endsWith("/reports") &&
    !event.route.id?.startsWith("/oauth/")
  )
    console.error(error);
  return { message: "Request failed. Please try again." };
};
