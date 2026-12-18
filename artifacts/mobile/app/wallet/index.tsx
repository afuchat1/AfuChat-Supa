import { Redirect } from "expo-router";

/** Bare /wallet URL — open the AfuPay wallet instead of falling into [handle]. */
export default function WalletIndex() {
  return <Redirect href="/app/afupay" />;
}
