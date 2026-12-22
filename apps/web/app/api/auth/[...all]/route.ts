import { auth } from "../../../../auth/better-auth";

/** Better Auth's own addresses, such as `/api/auth/sign-in/email`. */
const answer = (request: Request) => auth().handler(request);

export { answer as GET, answer as POST };
