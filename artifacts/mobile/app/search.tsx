// AfuSearch lives in the app shell at /app/afusearch.
//
// The search tab screen keeps its redirect, but a route inside the (tabs) group
// is not reachable from the root stack (the web shell, deep links and old
// /search links all resolve from the root), so this top-level route mirrors the
// /apps pattern and hands every /search visit to AfuSearch.
export { default } from "./(tabs)/search";
