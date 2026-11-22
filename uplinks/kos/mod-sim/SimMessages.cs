using System.Collections.Generic;
using kOS.Safe.Encapsulation;
using kOS.Safe.Encapsulation.Suffixes;

namespace Gonogo.KosUplink.Sim
{
    /*
     * kOS keeps messages between CPUs in kOS.dll, beside the vessel, so the
     * simulated CPUs carry their own: a CPU on the same craft gets a message at
     * the tick it is sent, as it does in the game.
     */

    /// <summary>A message one CPU sent another: its content and the mission times it was sent and received.</summary>
    sealed class Message : Answered
    {
        protected override string Path => "MESSAGE";

        public Message(Structure content, double sentAt, double receivedAt)
        {
            AddSuffix("CONTENT", new Suffix<Structure>(() => content));
            AddSuffix("SENTAT", new Suffix<ScalarValue>(() => sentAt));
            AddSuffix("RECEIVEDAT", new Suffix<ScalarValue>(() => receivedAt));
            AddSuffix("HASSENDER", new Suffix<BooleanValue>(() => false));
        }
    }

    /// <summary>A CPU's queue of messages from the other CPUs on the craft, oldest first.</summary>
    sealed class SimMessageQueue : Answered
    {
        readonly Queue<Structure> queue = new();
        protected override string Path => "MESSAGES";

        public SimMessageQueue()
        {
            AddSuffix("EMPTY", new Suffix<BooleanValue>(() => queue.Count == 0));
            AddSuffix("LENGTH", new Suffix<ScalarValue>(() => queue.Count));
            AddSuffix("POP", new Suffix<Structure>(() => queue.Dequeue()));
            AddSuffix("PEEK", new Suffix<Structure>(() => queue.Peek()));
            AddSuffix("CLEAR", new NoArgsVoidSuffix(() => queue.Clear()));
        }

        internal void Push(Structure message) => queue.Enqueue(message);
    }

    /// <summary>A CPU on the craft, as CORE or PROCESSOR(tag) gives it: its name tag, its messages and the way to send it one.</summary>
    sealed class KOSProcessor : Answered
    {
        readonly SimCpu target;
        protected override string Path => target.Tag == "" ? "PROCESSOR" : $"PROCESSOR(\"{target.Tag}\")";

        public KOSProcessor(SimCpu from, SimCpu target)
        {
            this.target = target;
            AddSuffix("TAG", new Suffix<StringValue>(() => new StringValue(target.Tag)));
            AddSuffix("MESSAGES", new Suffix<SimMessageQueue>(() => target.Messages));
            AddSuffix("CONNECTION", new Suffix<Connection>(() => new Connection(from, target)));
        }
    }

    /// <summary>The way from one CPU to another on the same craft, always open and with no delay.</summary>
    sealed class Connection : Answered
    {
        protected override string Path => "CONNECTION";

        public Connection(SimCpu from, SimCpu to)
        {
            AddSuffix("ISCONNECTED", new Suffix<BooleanValue>(() => true));
            AddSuffix("DELAY", new Suffix<ScalarValue>(() => 0));
            AddSuffix("SENDMESSAGE", new OneArgsSuffix<BooleanValue, Structure>(content =>
            {
                var now = from.Session.State.T;
                to.Messages.Push(new Message(content, now, now));
                from.Event("note", $"message to {to.Tag}");
                return true;
            }));
        }
    }
}
