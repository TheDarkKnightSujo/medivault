import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Alert
} from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import { apiService } from '../services/api';
import { ChatStatusResponse } from '../types';

const QUICK_PROMPTS = [
  'Show my latest cholesterol and lipid readings',
  'Are any of my biomarker tests out of range?',
  'When was my Vitamin D last checked?',
  'Compare my blood sugar readings over time'
];

export const MedicalChatScreen: React.FC = () => {
  const {
    chatMessages,
    isAskingChat,
    sendChatMessage,
    clearChatHistory,
    syncChatEmbeddings,
    selectReport,
    setScreen
  } = useMediVaultStore();

  const { theme } = useAppTheme();

  const [inputText, setInputText] = useState('');
  const [expandedCitationMessageId, setExpandedCitationMessageId] = useState<string | null>(null);
  const [chatStatus, setChatStatus] = useState<ChatStatusResponse | null>(null);
  const scrollViewRef = useRef<ScrollView>(null);

  const loadStatus = useCallback(async () => {
    const status = await apiService.getChatStatus();
    if (status) setChatStatus(status);
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const hasPendingReports = Boolean(chatStatus?.pendingReports);
  useEffect(() => {
    if (!hasPendingReports) return;
    const timer = setInterval(loadStatus, 5000);
    return () => clearInterval(timer);
  }, [hasPendingReports, loadStatus]);

  useEffect(() => {
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 100);
  }, [chatMessages, isAskingChat]);

  const handleSend = async (textToSend?: string) => {
    const text = (textToSend || inputText).trim();
    if (!text || isAskingChat) return;

    setInputText('');
    await sendChatMessage(text);
  };

  const handleSyncVectorStore = async () => {
    const queued = await syncChatEmbeddings();
    await loadStatus();
    Alert.alert(
      queued ? 'Indexing Queued' : 'Could Not Queue Indexing',
      queued ? 'Your reports will appear in chat after indexing finishes.' : 'Check the connection and try again.'
    );
  };

  const toggleCitation = (msgId: string) => {
    setExpandedCitationMessageId((prev) => (prev === msgId ? null : msgId));
  };

  const statusText = chatStatus
    ? `${chatStatus.isDbAvailable ? 'pgvector Active' : 'Fallback Mode'} • ${chatStatus.chunksIndexed} chunks${chatStatus.pendingReports ? ' • ' + chatStatus.pendingReports + ' pending' : ''}`
    : 'Connecting to RAG...';

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 44 : 0}
    >
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity style={styles.backBtn} onPress={() => setScreen('dashboard')}>
          <Text style={{ fontSize: 16, color: theme.primary, fontWeight: '700' }}>← Back</Text>
        </TouchableOpacity>

        <View style={{ alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, marginRight: 4 }}>🛡️</Text>
            <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>MediVault AI</Text>
          </View>
          <View style={styles.ragBadge}>
            <View
              style={[
                styles.ragDot,
                { backgroundColor: chatStatus?.isDbAvailable ? '#38A169' : '#D69E2E' }
              ]}
            />
            <Text
              style={[
                styles.ragBadgeText,
                { color: chatStatus?.isDbAvailable ? '#38A169' : '#D69E2E' }
              ]}
            >
              {statusText}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.clearBtn, { backgroundColor: theme.container }]}
          onPress={() => {
            Alert.alert('Clear Chat History', 'Are you sure you want to clear your conversation?', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Clear', style: 'destructive', onPress: clearChatHistory }
            ]);
          }}
        >
          <Text style={{ fontSize: 12, color: theme.textSecondary, fontWeight: '700' }}>Clear</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {chatMessages.length === 0 && (
          <View style={[styles.welcomeCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={[styles.aiAvatarLarge, { backgroundColor: theme.primary + '18' }]}>
              <Text style={{ fontSize: 32 }}>🤖</Text>
            </View>
            <Text style={[styles.welcomeTitle, { color: theme.textPrimary }]}>
              Clinical Health Intelligence
            </Text>
            <Text style={{ fontSize: 13, color: theme.textSecondary, textAlign: 'center', marginTop: 4, lineHeight: 18 }}>
              Ask natural language questions about your blood test reports, biomarker trends, and historical checkups.
              Every response is grounded in your verified medical records.
            </Text>

            <Text style={[styles.suggestionsHeader, { color: theme.textPrimary }]}>Suggested Inquiries:</Text>
            <View style={styles.quickPromptsGrid}>
              {QUICK_PROMPTS.map((prompt, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={[styles.quickPromptBtn, { backgroundColor: theme.container, borderColor: theme.border }]}
                  onPress={() => handleSend(prompt)}
                >
                  <Text style={{ fontSize: 14, marginRight: 6 }}>💡</Text>
                  <Text style={[styles.quickPromptText, { color: theme.textPrimary }]}>{prompt}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity style={styles.syncLink} onPress={handleSyncVectorStore}>
              <Text style={{ fontSize: 11, color: theme.primary, fontWeight: '700' }}>
                🔄 Re-index all reports with Neon pgvector
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {chatMessages.map((msg) => {
          const isUser = msg.role === 'user';
          const isExpanded = expandedCitationMessageId === msg.id;
          const citations = msg.citations || [];

          return (
            <View
              key={msg.id}
              style={[
                styles.messageRow,
                isUser ? styles.messageRowUser : styles.messageRowAssistant
              ]}
            >
              {!isUser && (
                <View style={[styles.assistantAvatar, { backgroundColor: theme.primary }]}>
                  <Text style={{ fontSize: 14, color: '#FFF' }}>🛡️</Text>
                </View>
              )}

              <View
                style={[
                  styles.messageBubble,
                  isUser
                    ? [styles.userBubble, { backgroundColor: theme.primary }]
                    : [styles.assistantBubble, { backgroundColor: theme.card, borderColor: theme.border }]
                ]}
              >
                <Text
                  style={[
                    styles.messageText,
                    isUser ? styles.userMessageText : [styles.assistantMessageText, { color: theme.textPrimary }]
                  ]}
                >
                  {msg.content}
                </Text>

                {!isUser && citations.length > 0 && (
                  <View style={styles.citationsContainer}>
                    <TouchableOpacity
                      style={[styles.citationToggleBtn, { backgroundColor: theme.container }]}
                      onPress={() => toggleCitation(msg.id)}
                    >
                      <Text style={{ fontSize: 11, color: theme.primary, fontWeight: '700' }}>
                        📄 {citations.length} Verified Source Citation{citations.length > 1 ? 's' : ''}{' '}
                        {isExpanded ? '▲' : '▼'}
                      </Text>
                    </TouchableOpacity>

                    {isExpanded && (
                      <View style={[styles.citationsList, { backgroundColor: theme.container }]}>
                        {citations.map((c, cIdx) => (
                          <TouchableOpacity
                            key={cIdx}
                            style={[styles.citationCard, { borderColor: theme.border }]}
                            onPress={() => {
                              if (c.reportId) {
                                selectReport(c.reportId);
                                setScreen('report_detail');
                              }
                            }}
                          >
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                              <Text style={[styles.citationTitle, { color: theme.primary }]}>
                                {c.reportTitle} →
                              </Text>
                              <Text style={{ fontSize: 10, color: theme.optimalGreen, fontWeight: '800' }}>
                                {(c.similarityScore * 100).toFixed(0)}% MATCH
                              </Text>
                            </View>
                            <Text style={{ fontSize: 11, color: theme.textSecondary, marginTop: 2 }}>
                              Lab: {c.labName} • {new Date(Number(c.dateCollectedEpochMs || Date.now())).toLocaleDateString()}
                            </Text>
                            <Text style={[styles.citationExcerpt, { color: theme.textSecondary }]}>
                              "{c.excerpt}"
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                )}

                {!isUser && msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && (
                  <View style={styles.suggestedFollowUps}>
                    {msg.suggestedQuestions.map((sq, sqIdx) => (
                      <TouchableOpacity
                        key={sqIdx}
                        style={[styles.suggestedQuestionBtn, { borderColor: theme.border }]}
                        onPress={() => handleSend(sq)}
                      >
                        <Text style={[styles.suggestedQuestionText, { color: theme.primary }]}>
                          ↳ {sq}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            </View>
          );
        })}

        {isAskingChat && (
          <View style={[styles.messageRow, styles.messageRowAssistant]}>
            <View style={[styles.assistantAvatar, { backgroundColor: theme.primary }]}>
              <Text style={{ fontSize: 14, color: '#FFF' }}>🛡️</Text>
            </View>
            <View style={[styles.assistantBubble, { backgroundColor: theme.card, borderColor: theme.border, paddingVertical: 12 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <ActivityIndicator size="small" color={theme.primary} />
                <Text style={{ fontSize: 12, color: theme.textSecondary, marginLeft: 8, fontWeight: '600' }}>
                  Scanning medical vectors & synthesizing response...
                </Text>
              </View>
            </View>
          </View>
        )}

        <View style={{ height: 20 }} />
      </ScrollView>

      <View style={[styles.inputContainer, { backgroundColor: theme.card, borderTopColor: theme.border }]}>
        <TextInput
          style={[styles.inputField, { backgroundColor: theme.container, color: theme.textPrimary, borderColor: theme.border }]}
          placeholder="Ask a question about your reports..."
          placeholderTextColor="#A0AEC0"
          value={inputText}
          onChangeText={setInputText}
          multiline
          maxLength={500}
        />

        <TouchableOpacity
          style={[
            styles.sendBtn,
            { backgroundColor: inputText.trim().length > 0 && !isAskingChat ? theme.primary : '#CBD5E0' }
          ]}
          onPress={() => handleSend()}
          disabled={inputText.trim().length === 0 || isAskingChat}
        >
          <Text style={{ fontSize: 16, color: '#FFF', fontWeight: '800' }}>↑</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingTop: Platform.OS === 'ios' ? 12 : 24,
    paddingBottom: 10,
    borderBottomWidth: 1
  },
  backBtn: { paddingVertical: 6, paddingRight: 8 },
  screenTitle: { fontSize: 16, fontWeight: '800' },
  ragBadge: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  ragDot: { width: 6, height: 6, borderRadius: 3, marginRight: 4 },
  ragBadgeText: { fontSize: 10, fontWeight: '700' },
  clearBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  scrollContent: { padding: 12, flexGrow: 1 },
  welcomeCard: { borderRadius: 16, borderWidth: 1, padding: 18, alignItems: 'center', marginTop: 10, marginBottom: 16 },
  aiAvatarLarge: { width: 64, height: 64, borderRadius: 32, justifyContent: 'center', alignItems: 'center', marginBottom: 10 },
  welcomeTitle: { fontSize: 18, fontWeight: '800' },
  suggestionsHeader: { fontSize: 13, fontWeight: '700', alignSelf: 'flex-start', marginTop: 18, marginBottom: 8 },
  quickPromptsGrid: { width: '100%', gap: 8 },
  quickPromptBtn: { flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: 10, borderWidth: 1 },
  quickPromptText: { fontSize: 12, fontWeight: '600', flex: 1 },
  syncLink: { marginTop: 14, padding: 6 },
  messageRow: { flexDirection: 'row', marginVertical: 6, alignItems: 'flex-end' },
  messageRowUser: { justifyContent: 'flex-end' },
  messageRowAssistant: { justifyContent: 'flex-start' },
  assistantAvatar: { width: 28, height: 28, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginRight: 8, marginBottom: 4 },
  messageBubble: { maxWidth: '82%', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { borderBottomRightRadius: 2 },
  assistantBubble: { borderBottomLeftRadius: 2, borderWidth: 1 },
  messageText: { fontSize: 14, lineHeight: 20 },
  userMessageText: { color: '#FFF', fontWeight: '500' },
  assistantMessageText: { fontWeight: '400' },
  citationsContainer: { marginTop: 10, borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: 8 },
  citationToggleBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, alignSelf: 'flex-start' },
  citationsList: { marginTop: 6, borderRadius: 8, padding: 8 },
  citationCard: { borderBottomWidth: 1, paddingBottom: 6, marginBottom: 6 },
  citationTitle: { fontSize: 12, fontWeight: '700' },
  citationExcerpt: { fontSize: 11, fontStyle: 'italic', marginTop: 4 },
  suggestedFollowUps: { marginTop: 10, gap: 6 },
  suggestedQuestionBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  suggestedQuestionText: { fontSize: 12, fontWeight: '600' },
  inputContainer: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1 },
  inputField: { flex: 1, borderRadius: 20, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8, fontSize: 14, maxHeight: 100 },
  sendBtn: { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center', marginLeft: 8 }
});
