// ==========================================
// SPARKS: CALL AND CHAT SUMMARIES ON THIS PHONE
// ==========================================
// useSparksFeatures(): each optional feature's state, kept current, and
// turnOn / turnOff that ask first where the work is heavy for this phone
// (services/sparksFeatures.ts has the rules and the words).
import { useCallback, useEffect, useState } from "react";
import { Alert, Platform } from "react-native";

import { featureStates, getSparksSdk, onFeatureStates, setSparksFeature } from "@/services/sparksSdk";
import {
  FEATURE_COPY,
  PROMPT_NO,
  PROMPT_YES,
  needsConfirm,
  phoneWord,
  type FeatureState,
  type SparksFeatureName,
} from "@/services/sparksFeatures";

export function useSparksFeatures() {
  const [states, setStates] = useState<FeatureState[]>(() => featureStates());

  // The SDK starts after login; until then there's nothing to show.
  useEffect(() => {
    let off = () => {};
    let tries = 0;
    const attach = () => {
      if (!getSparksSdk()) return false;
      setStates(featureStates());
      off = onFeatureStates(setStates);
      return true;
    };
    if (attach()) return () => off();
    const timer = setInterval(() => {
      tries += 1;
      if (attach() || tries > 40) clearInterval(timer);
    }, 250);
    return () => {
      clearInterval(timer);
      off();
    };
  }, []);

  const get = useCallback((feature: SparksFeatureName) => states.find((s) => s.feature === feature) || null, [states]);

  const apply = useCallback(async (feature: SparksFeatureName, enabled: boolean) => {
    await setSparksFeature(feature, enabled);
    setStates(featureStates());
  }, []);

  /**
   * Turn on, after a plain "this can make your phone warm" question where that's
   * true. "Not now" saves off. `confirmed`: the person already read that note
   * (the first-use card in a call shows it), so don't ask twice.
   */
  const turnOn = useCallback(
    (feature: SparksFeatureName, confirmed = false) => {
      const state = get(feature);
      if (confirmed || !state || !needsConfirm(state, true)) {
        void apply(feature, true);
        return;
      }
      const copy = FEATURE_COPY[feature];
      Alert.alert(copy.promptTitle, copy.promptBody(phoneWord(Platform.OS)), [
        { text: PROMPT_NO, style: "cancel", onPress: () => void apply(feature, false) },
        { text: PROMPT_YES, onPress: () => void apply(feature, true) },
      ]);
    },
    [apply, get],
  );

  const turnOff = useCallback((feature: SparksFeatureName) => void apply(feature, false), [apply]);

  return { states, get, turnOn, turnOff };
}
