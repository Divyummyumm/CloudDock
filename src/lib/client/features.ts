"use client";

import { createContext, useContext } from "react";
import type { Features } from "./types";

export const ALL_ON: Features = { upload: true, share: true, download: true };
export const FeatureContext = createContext<Features>(ALL_ON);
export const useFeatures = () => useContext(FeatureContext);
