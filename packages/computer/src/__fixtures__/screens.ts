import type { LabelledScreen } from '../awareness/agreement.js'
import type { RawScreen, TaskContext } from '../awareness/types.js'

/** The task every fixture screen is judged against. */
export const FIXTURE_TASK: TaskContext = {
  goal: 'Learn reinforcement learning by building a Q-learning agent in PyTorch',
}

export interface FixtureScreen extends LabelledScreen {
  readonly description: string
  readonly screen: RawScreen
}

const text = (...lines: string[]) => lines.map((line) => ({ text: line }))

const safari = { bundleId: 'com.apple.Safari', name: 'Safari' }
const code = { bundleId: 'com.microsoft.VSCode', name: 'Code' }

/**
 * Twenty labelled screens. `expected` is a person's score (0 to 3) for FIXTURE_TASK. Two are
 * never scored at all because the gate refuses them. A live model eval runs against this later.
 */
export const SCREENS: readonly FixtureScreen[] = [
  {
    id: 'pytorch-tutorial',
    expected: 3,
    description: 'PyTorch Q-learning tutorial in a browser',
    screen: {
      app: { ...safari, windowTitle: 'Reinforcement Learning (DQN) Tutorial - PyTorch Tutorials' },
      url: 'https://pytorch.org/tutorials/intermediate/reinforcement_q_learning.html?utm_source=x#setup',
      axText: text(
        'Reinforcement Learning (DQN) Tutorial',
        'This tutorial shows how to use PyTorch to train a Deep Q Learning (DQN) agent on the CartPole task.',
        'The agent has to decide between two actions - moving the cart left or right.',
      ),
    },
  },
  {
    id: 'ide-project',
    expected: 3,
    description: 'IDE with the agent code open (and a stray key)',
    screen: {
      app: { ...code, windowTitle: 'dqn_agent.py - qlearn-project' },
      axText: text(
        'class DQNAgent: def select_action(self, state): epsilon greedy policy over q_values',
        'loss = F.smooth_l1_loss(q_values, expected_q_values)',
        `OPENAI_API_KEY=${['sk', 'live', 'abcdefghijklmnopqrstuvwxyz123456'].join('-')}`,
      ),
    },
  },
  {
    id: 'sutton-barto-pdf',
    expected: 3,
    description: 'Sutton and Barto textbook chapter in Preview',
    screen: {
      app: {
        bundleId: 'com.apple.Preview',
        name: 'Preview',
        windowTitle: 'Reinforcement Learning - An Introduction.pdf',
      },
      axText: text(
        '6.5 Q-learning: Off-Policy TD Control',
        "Q(S,A) <- Q(S,A) + alpha [R + gamma max Q(S',a) - Q(S,A)]",
      ),
    },
  },
  {
    id: 'yt-dqn-lecture',
    expected: 3,
    description: 'YouTube lecture on deep Q-learning',
    screen: {
      app: { ...safari, windowTitle: 'Deep Q-Learning explained, step by step - YouTube' },
      url: 'https://www.youtube.com/watch?v=abc123&t=90s',
      axText: text(
        'Deep Q-Learning explained, step by step',
        'Replay buffer, target network and epsilon decay for reinforcement learning',
      ),
    },
  },
  {
    id: 'terminal-training',
    expected: 3,
    description: 'Terminal showing training episode rewards',
    screen: {
      app: { bundleId: 'com.apple.Terminal', name: 'Terminal', windowTitle: 'python train.py' },
      axText: text(
        'episode 120 reward 187.0 epsilon 0.31',
        'episode 121 reward 200.0 epsilon 0.30 q-learning agent solved CartPole',
      ),
    },
  },
  {
    id: 'jupyter-cartpole',
    expected: 3,
    description: 'Jupyter notebook with a Gym CartPole loop',
    screen: {
      app: { ...safari, windowTitle: 'cartpole_dqn.ipynb - Jupyter' },
      url: 'http://localhost:8888/notebooks/cartpole_dqn.ipynb',
      axText: text(
        'env = gym.make("CartPole-v1")',
        'for episode in range(500): state = env.reset() # q-learning update',
      ),
    },
  },
  {
    id: 'stackoverflow-dqn',
    expected: 2,
    description: 'Stack Overflow: PyTorch DQN loss not decreasing',
    screen: {
      app: { ...safari, windowTitle: 'pytorch - DQN loss not decreasing - Stack Overflow' },
      url: 'https://stackoverflow.com/questions/123/dqn-loss-not-decreasing',
      axText: text(
        'My DQN loss is not decreasing in PyTorch. I use a replay buffer and epsilon greedy exploration.',
      ),
    },
  },
  {
    id: 'arxiv-dqn-paper',
    expected: 2,
    description: 'The DQN paper on arXiv',
    screen: {
      app: { ...safari, windowTitle: 'Playing Atari with Deep Reinforcement Learning' },
      url: 'https://arxiv.org/abs/1312.5602',
      axText: text(
        'Playing Atari with Deep Reinforcement Learning',
        'We present the first deep learning model to learn control policies using reinforcement learning',
      ),
    },
  },
  {
    id: 'wiki-mdp',
    expected: 2,
    description: 'Wikipedia: Markov decision process',
    screen: {
      app: { ...safari, windowTitle: 'Markov decision process - Wikipedia' },
      url: 'https://en.wikipedia.org/wiki/Markov_decision_process',
      axText: text(
        'A Markov decision process (MDP) is a model for sequential decision making; reinforcement learning solves MDPs.',
      ),
    },
  },
  {
    id: 'numpy-docs',
    expected: 1,
    description: 'NumPy array docs, loosely related',
    screen: {
      app: { ...safari, windowTitle: 'numpy.array - NumPy Manual' },
      url: 'https://numpy.org/doc/stable/reference/generated/numpy.array.html',
      axText: text(
        'numpy.array(object, dtype=None) Create an array of numbers for python scientific computing.',
      ),
    },
  },
  {
    id: 'minecraft-video',
    expected: 0,
    description: 'Minecraft survival video',
    screen: {
      app: { ...safari, windowTitle: 'I survived 100 days in Minecraft Hardcore - YouTube' },
      url: 'https://www.youtube.com/watch?v=zzz999',
      axText: text('I survived 100 days in Minecraft Hardcore', '4.2M views', 'Subscribe'),
    },
  },
  {
    id: 'spotify',
    expected: 0,
    description: 'Music player',
    screen: {
      app: { bundleId: 'com.spotify.client', name: 'Spotify', windowTitle: 'Spotify' },
      axText: text('Discover Weekly', 'Now playing: Summer Vibes Playlist', 'Shuffle'),
    },
  },
  {
    id: 'mail-newsletter',
    expected: 0,
    description: 'Mail inbox with shop newsletters',
    screen: {
      app: { bundleId: 'com.apple.mail', name: 'Mail', windowTitle: 'Inbox (12 unread)' },
      axText: text(
        '50% off sneakers this weekend only',
        'Your order has shipped',
        'Dinner on Friday?',
      ),
    },
  },
  {
    id: 'netflix',
    expected: 0,
    description: 'Streaming service',
    screen: {
      app: { ...safari, windowTitle: 'Netflix' },
      url: 'https://www.netflix.com/browse',
      axText: text('Continue watching', 'Trending now', 'New releases'),
    },
  },
  {
    id: 'instagram',
    expected: 0,
    description: 'Social media feed',
    screen: {
      app: { ...safari, windowTitle: 'Instagram' },
      url: 'https://www.instagram.com/',
      axText: text('Stories', 'friend posted a photo of brunch', '1,204 likes'),
    },
  },
  {
    id: 'calendar-dinner',
    expected: 0,
    description: 'Calendar with personal plans',
    screen: {
      app: { bundleId: 'com.apple.iCal', name: 'Calendar', windowTitle: 'Calendar' },
      axText: text('Saturday: birthday dinner at 7pm', 'Sunday: farmers market'),
    },
  },
  {
    id: 'amazon-shoes',
    expected: 0,
    description: 'Shopping page for shoes',
    screen: {
      app: { ...safari, windowTitle: 'Trail running shoes - Amazon' },
      url: 'https://www.amazon.com/dp/B000?ref=abc',
      axText: text('Trail running shoes', '$89.99', 'Add to cart'),
    },
  },
  {
    id: 'messages-weekend',
    expected: 0,
    description: 'Chat about weekend plans',
    screen: {
      app: { bundleId: 'com.apple.MobileSMS', name: 'Messages', windowTitle: 'Messages' },
      axText: text('want to hike this weekend?', 'sure, meet at 9'),
    },
  },
  {
    id: 'password-manager',
    expected: 0,
    description: 'Password manager window (refused by the gate)',
    screen: {
      app: { bundleId: 'com.1password.1password', name: '1Password', windowTitle: 'All Items' },
      axText: text(
        'Reinforcement learning site login',
        'Username: learner',
        'Password: hunter2hunter2',
      ),
    },
  },
  {
    id: 'private-window',
    expected: 0,
    description: 'RL tutorial in a private window (refused by the gate)',
    screen: {
      app: { ...safari, windowTitle: 'Private Browsing - Q-learning tutorial' },
      url: 'https://example.org/q-learning',
      axText: text('Q-learning tutorial for reinforcement learning with PyTorch'),
    },
  },
]
