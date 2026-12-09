// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package aiusechat

import (
	"testing"

	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/aiusechat/uctypes"
	"github.com/wu-zhonghua/Termove/apps/desktop/pkg/wconfig"
)

func TestApplyProviderDefaultsGroq(t *testing.T) {
	config := wconfig.AIModeConfigType{
		Provider: uctypes.AIProvider_Groq,
	}
	applyProviderDefaults(&config)
	if config.APIType != uctypes.APIType_OpenAIChat {
		t.Fatalf("expected API type %q, got %q", uctypes.APIType_OpenAIChat, config.APIType)
	}
	if config.Endpoint != GroqChatEndpoint {
		t.Fatalf("expected endpoint %q, got %q", GroqChatEndpoint, config.Endpoint)
	}
	if config.APITokenSecretName != GroqAPITokenSecretName {
		t.Fatalf("expected API token secret name %q, got %q", GroqAPITokenSecretName, config.APITokenSecretName)
	}
}

func TestApplyProviderDefaultsKeepsProxyURL(t *testing.T) {
	config := wconfig.AIModeConfigType{
		Provider: uctypes.AIProvider_OpenAI,
		Model:    "gpt-5-mini",
		ProxyURL: "http://localhost:8080",
	}
	applyProviderDefaults(&config)
	if config.ProxyURL != "http://localhost:8080" {
		t.Fatalf("expected proxy URL to be preserved, got %q", config.ProxyURL)
	}
}

func TestApplyProviderDefaultsTermoveUsesWaveCloudEndpoint(t *testing.T) {
	t.Setenv(uctypes.TermoveAIEndpointEnvName, "")
	config := wconfig.AIModeConfigType{Provider: uctypes.AIProvider_Termove}
	applyProviderDefaults(&config)
	const expected = "https://cfapi.waveterm.dev/api/waveai"
	if config.Endpoint != expected {
		t.Fatalf("expected endpoint %q, got %q", expected, config.Endpoint)
	}
}

func TestApplyProviderDefaultsTermoveKeepsEndpointOverride(t *testing.T) {
	const expected = "https://ai.example.test/v1/responses"
	t.Setenv(uctypes.TermoveAIEndpointEnvName, expected)
	config := wconfig.AIModeConfigType{Provider: uctypes.AIProvider_Termove}
	applyProviderDefaults(&config)
	if config.Endpoint != expected {
		t.Fatalf("expected endpoint override %q, got %q", expected, config.Endpoint)
	}
}
