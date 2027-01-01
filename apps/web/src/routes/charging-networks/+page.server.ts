import { leaderboard } from "@evolve/database";
export const load = async () => ({ board: await leaderboard() });
