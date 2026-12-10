import React, { Component, ComponentType, PropsWithChildren } from "react";
import { StyleSheet, Text, View } from "react-native";

import { ErrorFallback, ErrorFallbackProps } from "@/components/ErrorFallback";
import {
  isChunkLoadFailure,
  isWebRuntime,
  recoverFromChunkLoadFailure,
} from "@/lib/chunkLoadRecovery";
import { reportCrash } from "@/lib/crashReporter";

export type ErrorBoundaryProps = PropsWithChildren<{
  FallbackComponent?: ComponentType<ErrorFallbackProps>;
  onError?: (error: Error, stackTrace: string) => void;
}>;

type ErrorBoundaryState = {
  error: Error | null;
  componentStack: string | null;
  /** A stale web chunk was caught; the document is reloading the current build. */
  recoveringFromStaleChunk: boolean;
};

/**
 * This is a special case for for using the class components. Error boundaries must be class components because React only provides error boundary functionality through lifecycle methods (componentDidCatch and getDerivedStateFromError) which are not available in functional components.
 * https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary
 */
export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    error: null,
    componentStack: null,
    recoveringFromStaleChunk: false,
  };

  static defaultProps: {
    FallbackComponent: ComponentType<ErrorFallbackProps>;
  } = {
    FallbackComponent: ErrorFallback,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      error,
      componentStack: null,
      // A web deployment replaces the previous build's hashed chunks. When a
      // lazily loaded chunk can no longer be fetched, the current build is
      // what the user needs, not a crash report.
      recoveringFromStaleChunk: isWebRuntime() && isChunkLoadFailure(error),
    };
  }

  componentDidCatch(error: Error, info: { componentStack: string }): void {
    this.setState({ componentStack: info.componentStack });

    // Stale chunk: reload once to pick up the deployed build. When a reload is
    // already in flight, or was attempted moments ago, fall through to the
    // normal crash UI instead of looping.
    if (this.state.recoveringFromStaleChunk) {
      if (recoverFromChunkLoadFailure()) {
        // If the document cannot reload (a locked-down webview, say), show the
        // crash screen instead of leaving an inert "Updating" view.
        this.recoveryTimer = setTimeout(() => {
          if (this.state.recoveringFromStaleChunk) {
            this.setState({ recoveringFromStaleChunk: false });
          }
        }, 4000);
        return;
      }
      this.setState({ recoveringFromStaleChunk: false });
    }

    console.error("[ErrorBoundary] Caught error:", error.message);
    console.error("[ErrorBoundary] Stack:", error.stack);
    console.error("[ErrorBoundary] Component stack:", info.componentStack);

    try {
      reportCrash({
        error_type: "react_render",
        error_message: error.message,
        stack_trace: error.stack,
        component_stack: info.componentStack,
      });
    } catch {
      // Crash reporting must never prevent the fallback UI from rendering.
    }

    if (typeof this.props.onError === "function") {
      try {
        this.props.onError(error, info.componentStack);
      } catch {
        // An optional error callback is outside the boundary's recovery path.
      }
    }
  }

  private recoveryTimer: ReturnType<typeof setTimeout> | null = null;

  componentWillUnmount(): void {
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
  }

  resetError = (): void => {
    this.setState({
      error: null,
      componentStack: null,
      recoveringFromStaleChunk: false,
    });
  };

  render() {
    const { FallbackComponent } = this.props;

    if (this.state.error && this.state.recoveringFromStaleChunk) {
      return (
        <View style={styles.updating}>
          <Text style={styles.updatingText}>Updating AfuChat…</Text>
        </View>
      );
    }

    return this.state.error && FallbackComponent ? (
      <FallbackComponent
        error={this.state.error}
        resetError={this.resetError}
        componentStack={this.state.componentStack ?? undefined}
      />
    ) : (
      this.props.children
    );
  }
}

const styles = StyleSheet.create({
  updating: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F5F0E8",
  },
  updatingText: { color: "#171717", fontSize: 15, fontWeight: "600" },
});
