import { metadata } from "../../lib/server/auth";
import { json } from "@sveltejs/kit";
export const GET = () => json(metadata);
