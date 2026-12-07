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
import { MedicalUseNotice } from '../components/MedicalUseNotice';
import { ReportChatReply } from '../components/ReportChatReply';
import { ChatAnswer } from '../components/ChatAnswer';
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

  const statusText = chatStatus?.pendingReports ? 'Preparing recent reports' : chatStatus && !chatStatus.isDbAvailable ? 'Report search unavailable' : '';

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
          <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>MediVault chat</Text>
          {!!statusText && <Text style={{ fontSize: 11, color: theme.textSecondary }}>{statusText}</Text>}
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
        <MedicalUseNotice ai="chat" />
        {chatMessages.length === 0 && (
          <View style={[styles.welcomeCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.welcomeTitle, { color: theme.textPrimary }]}>
              Ask about your reports
            </Text>
            <Text style={{ fontSize: 13, color: theme.textSecondary, textAlign: 'center', marginTop: 4, lineHeight: 18 }}>
              Look up a reading, compare results, or open the source report from a reply.
            </Text>

            <Text style={[styles.suggestionsHeader, { color: theme.textPrimary }]}>Suggested questions</Text>
            <View style={styles.quickPromptsGrid}>
              {QUICK_PROMPTS.map((prompt, idx) => (
                <TouchableOpacity
                  key={idx}
                  style={[styles.quickPromptBtn, { backgroundColor: theme.container, borderColor: theme.border }]}
                  onPress={() => handleSend(prompt)}
                >

                  <Text style={[styles.quickPromptText, { color: theme.textPrimary }]}>{prompt}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity style={styles.syncLink} onPress={handleSyncVectorStore}>
              <Text style={{ fontSize: 11, color: theme.primary, fontWeight: '700' }}>
                Refresh report search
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

              <View
                style={[
                  styles.messageBubble,
                  isUser
                    ? [styles.userBubble, { backgroundColor: theme.primary }]
                    : [styles.assistantBubble, { backgroundColor: theme.card, borderColor: theme.border }]
                ]}
              >
                {isUser ? (
                  <Text style={[styles.messageText, styles.userMessageText]}>{msg.content}</Text>
                ) : (
                  <ChatAnswer content={msg.content} color={theme.textPrimary} mutedColor={theme.textSecondary} />
                )}

                {!isUser && msg.replyReceipt && <ReportChatReply reply={msg.content} receipt={msg.replyReceipt} />}

                {!isUser && citations.length > 0 && (
                  <View style={[styles.citationsContainer, { borderTopColor: theme.border }]}>
                    <TouchableOpacity
                      style={[styles.citationToggleBtn, { backgroundColor: theme.container }]}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: isExpanded }}
                      onPress={() => toggleCitation(msg.id)}
                    >
                      <Text style={{ fontSize: 11, color: theme.primary, fontWeight: '700' }}>
                        Sources ({citations.length}){' '}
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
                            </View>
                            <Text style={{ fontSize: 11, color: theme.textSecondary, marginTop: 2 }}>
                              {[c.labName, c.dateCollectedEpochMs ? new Date(Number(c.dateCollectedEpochMs)).toLocaleDateString() : null].filter(Boolean).join(' · ')}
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
                    <Text style={[styles.followUpLabel, { color: theme.textSecondary }]}>Follow-up questions</Text>
                    {msg.suggestedQuestions.map((sq, sqIdx) => (
                      <TouchableOpacity
                        key={sqIdx}
                        style={[styles.suggestedQuestionBtn, { borderColor: theme.border }]}
                        onPress={() => handleSend(sq)}
                      >
                        <Text style={[styles.suggestedQuestionText, { color: theme.primary }]}>
                          {sq}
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
            <View style={[styles.assistantBubble, { backgroundColor: theme.card, borderColor: theme.border, paddingVertical: 12 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <ActivityIndicator size="small" color={theme.primary} />
                <Text style={{ fontSize: 12, color: theme.textSecondary, marginLeft: 8, fontWeight: '600' }}>
                  Looking through your reports…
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
  clearBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  scrollContent: { padding: 12, flexGrow: 1 },
  welcomeCard: { borderRadius: 16, borderWidth: 1, padding: 18, alignItems: 'center', marginTop: 10, marginBottom: 16 },
  welcomeTitle: { fontSize: 18, fontWeight: '800' },
  suggestionsHeader: { fontSize: 13, fontWeight: '700', alignSelf: 'flex-start', marginTop: 18, marginBottom: 8 },
  quickPromptsGrid: { width: '100%', gap: 8 },
  quickPromptBtn: { flexDirection: 'row', alignItems: 'center', padding: 10, borderRadius: 10, borderWidth: 1 },
  quickPromptText: { fontSize: 12, fontWeight: '600', flex: 1 },
  syncLink: { marginTop: 14, padding: 6 },
  messageRow: { flexDirection: 'row', marginVertical: 8, alignItems: 'flex-start' },
  messageRowUser: { justifyContent: 'flex-end' },
  messageRowAssistant: { justifyContent: 'flex-start' },
  messageBubble: { maxWidth: '82%', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { borderBottomRightRadius: 2 },
  assistantBubble: { flex: 1, maxWidth: 620, minWidth: 0, borderRadius: 14, borderTopLeftRadius: 4, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  messageText: { fontSize: 14, lineHeight: 20 },
  userMessageText: { color: '#FFF', fontWeight: '500' },
  citationsContainer: { marginTop: 14, borderTopWidth: 1, paddingTop: 10 },
  citationToggleBtn: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 7, alignSelf: 'flex-start' },
  citationsList: { marginTop: 6, borderRadius: 8, padding: 8 },
  citationCard: { borderBottomWidth: 1, paddingBottom: 6, marginBottom: 6 },
  citationTitle: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontWeight: '700' },
  citationExcerpt: { fontSize: 11, fontStyle: 'italic', marginTop: 4 },
  suggestedFollowUps: { marginTop: 10, gap: 6 },
  followUpLabel: { fontSize: 12, fontWeight: '600' },
  suggestedQuestionBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  suggestedQuestionText: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  inputContainer: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1 },
  inputField: { flex: 1, borderRadius: 20, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8, fontSize: 14, maxHeight: 100 },
  sendBtn: { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center', marginLeft: 8 }
});
