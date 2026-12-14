// Spark Editor entry point.
import "./ui/app.js";
import { store } from "./store.js";
import * as actions from "./actions.js";

// A handle for the console and for automated tests.
window.sparkEditor = { store, actions };
