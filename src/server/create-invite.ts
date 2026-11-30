import { Accounts } from "./accounts.ts";
import { getDatabase } from "./database.ts";

const invite = new Accounts(getDatabase()).createInvite();
console.log(invite);
