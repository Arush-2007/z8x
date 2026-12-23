const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Whether only this computer can open the web app. `npm start` runs the production
 * version there, without the services that customers need.
 */
export const isOnThisComputer = (
  env: Record<string, string | undefined>,
): boolean =>
  LOCAL_HOSTS.includes(URL.parse(env.BETTER_AUTH_URL ?? "")?.hostname ?? "");
