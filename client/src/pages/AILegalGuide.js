import React, { useState, useEffect } from 'react';
import { api } from '../utils/api';
import SampleNotice from '../components/SampleNotice';
import Icon from '../components/Icon';

// Answers use **bold** and *italic* marks
function formatAnswer(text) {
  return text.split(/(\*\*.+?\*\*|\*[^*\n]+\*)/g).map((part, i) => {
    if (i % 2 === 0) return part;
    return part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <em key={i}>{part.slice(1, -1)}</em>;
  });
}

export default function AILegalGuide() {
  const [question, setQuestion] = useState('');
  const [conversation, setConversation] = useState([]);
  const [suggestedQuestions, setSuggestedQuestions] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.getAIQuestions()
      .then(data => setSuggestedQuestions(data.questions || []))
      .catch(() => {});
  }, []);

  const askQuestion = async (q) => {
    const text = q || question;
    if (!text.trim()) return;

    setConversation(prev => [...prev, { type: 'user', text }]);
    setQuestion('');
    setLoading(true);

    try {
      const result = await api.askAI(text);
      setConversation(prev => [...prev, {
        type: 'ai',
        text: result.answer,
        confidence: result.confidence,
        escalate: result.escalate,
        disclaimer: result.disclaimer,
      }]);
    } catch (err) {
      setConversation(prev => [...prev, { type: 'ai', text: 'Sorry, I encountered an error. Please try again.' }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ai-guide page-with-nav">
      <button className="back-btn" onClick={() => window.history.back()}>← Back</button>
      <h2 style={{ color: '#1C2A40', marginBottom: 4 }}>AI Legal Guide <Icon e="🤖" /></h2>
      <SampleNotice label="General guidance">
        Answers here are pre-written general information, chosen by matching words in your question. They are not live AI and not legal advice. For your own situation, speak to an advocate.
      </SampleNotice>

      {conversation.length === 0 && (
        <>
          <div className="ai-bubble">
            <Icon e="🤖" /> Hello! Pick a common legal question below, or type your own to find general guidance on it.
          </div>
          <h3 style={{ fontSize: 15, marginBottom: 12, color: '#475569' }}>Quick Questions:</h3>
          <div className="suggested-questions">
            {suggestedQuestions.map((q, i) => (
              <div key={i} className="suggested-q" onClick={() => askQuestion(q)}>{q}</div>
            ))}
          </div>
        </>
      )}

      {conversation.map((msg, i) => (
        <div key={i} style={{ marginBottom: 16 }}>
          {msg.type === 'user' ? (
            <div className="chat-msg sent" style={{ marginLeft: 'auto' }}>{msg.text}</div>
          ) : (
            <div>
              <div className="ai-bubble">
                <div className="ai-response">{formatAnswer(msg.text)}</div>
                {msg.disclaimer && <div className="disclaimer"><Icon e="⚖" /> {msg.disclaimer}</div>}
              </div>
              {msg.escalate && (
                <div className="ai-escalate">
                  <Icon e="⚠" /> For your specific situation, we recommend speaking with an advocate.{' '}
                  <a href="/book" style={{ fontWeight: 600 }}>Book a Free Consultation →</a>
                </div>
              )}
            </div>
          )}
        </div>
      ))}

      {loading && (
        <div className="ai-bubble" style={{ opacity: 0.6 }}>Finding an answer…</div>
      )}

      <div className="ai-input-area">
        <input placeholder="Ask anything about law..." value={question}
          onChange={e => setQuestion(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && askQuestion()} />
        <button className="btn btn-gold btn-sm" onClick={() => askQuestion()} disabled={loading}>➤</button>
      </div>

      {conversation.length > 0 && (
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <a href="/book" className="btn btn-outline btn-sm">Book a Consultation to speak with an advocate</a>
        </div>
      )}
    </div>
  );
}
