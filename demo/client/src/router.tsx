/**
 * TanStack Router Configuration
 */

import {
  createRouter,
  createRootRoute,
  createRoute,
  Outlet,
} from "@tanstack/react-router";
import { HomePage } from "./routes/home";
import { GamePage } from "./routes/game";

// =============================================================================
// Root Layout
// =============================================================================

const rootRoute = createRootRoute({
  component: () => <Outlet />,
});

// =============================================================================
// Routes
// =============================================================================

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: HomePage,
});

const gameRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/$gameId/$roomId",
  component: GamePage,
});

// =============================================================================
// Router
// =============================================================================

const routeTree = rootRoute.addChildren([homeRoute, gameRoute]);

export const router = createRouter({ routeTree });

// =============================================================================
// Type Registration
// =============================================================================

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
