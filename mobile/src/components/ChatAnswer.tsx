import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

function formatInline(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*)/g).map((part, index) => {
    if (index % 2 === 0) return part;
    const bold = part.startsWith('**');
    const markerLength = bold ? 2 : 1;
    return (
      <Text key={index} style={bold ? styles.bold : styles.italic}>
        {part.slice(markerLength, -markerLength)}
      </Text>
    );
  });
}

export function ChatAnswer({ content, color, mutedColor }: {
  content: string;
  color: string;
  mutedColor: string;
}) {
  const lines = content.trim().split(/\r?\n/);
  return (
    <View style={styles.answer}>
      {lines.map((rawLine, index) => {
        const line = rawLine.trim();
        if (!line) {
          return lines[index - 1]?.trim()
            ? <View key={index} style={styles.paragraphGap} />
            : null;
        }

        const heading = /^#{1,6}\s+(.+)$/.exec(line)
          ?? (index === 0 ? /^\*\*([^*]+)\*\*$/.exec(line) : null);
        if (heading) {
          return (
            <Text key={index} accessibilityRole="header" style={[styles.heading, { color }]}>
              {formatInline(heading[1])}
            </Text>
          );
        }

        const item = /^(?:[-*+]\s+|(\d+)[.)]\s+)(.+)$/.exec(line);
        if (item) {
          return (
            <View key={index} style={styles.listItem}>
              <Text style={[styles.marker, { color: mutedColor }]}>{item[1] ? item[1] + '.' : '•'}</Text>
              <Text style={[styles.body, styles.listText, { color }]}>{formatInline(item[2])}</Text>
            </View>
          );
        }

        return <Text key={index} style={[styles.body, { color }]}>{formatInline(line)}</Text>;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  answer: { gap: 4 },
  heading: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  body: { fontSize: 14, lineHeight: 21 },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  paragraphGap: { height: 3 },
  listItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  marker: { fontSize: 13, lineHeight: 21, minWidth: 10 },
  listText: { flex: 1, minWidth: 0 }
});
