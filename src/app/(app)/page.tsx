import { redirect } from "next/navigation";

// The order dashboard (/orders) is home.
export default function HomePage() {
  redirect("/orders");
}
