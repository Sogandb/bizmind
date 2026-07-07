#!/bin/bash
# BizMind - Start both backend and frontend servers
# Usage: ./start.sh
#
# Prerequisites:
#   1. Python 3.10+ with venv:  cd backend && python3 -m venv venv && source venv/bin/activate && pip install -r requirements.txt
#   2. Node.js 18+ and Bun:   npm install -g bun
#   3. Copy backend/.env.example to backend/.env and set GROQ_API_KEY
#   4. Seed database:         cd backend && python seed.py

set -e

# Determine Python binary (prefer venv, fallback to system)
if [ -f "backend/venv/bin/python3" ]; then
    PYTHON="backend/venv/bin/python3"
    echo "📦 Using backend/venv"
elif [ -f ".venv/bin/python3" ]; then
    PYTHON=".venv/bin/python3"
    echo "📦 Using .venv"
else
    PYTHON="python3"
    echo "📦 Using system Python (consider creating a venv)"
fi

echo "🚀 Starting BizMind..."

# Start Python backend
echo "📦 Starting Python backend (port 8000)..."
cd backend
$PYTHON -u run.py &
BACKEND_PID=$!
cd ..

# Wait for backend to be ready
echo "⏳ Waiting for backend..."
for i in $(seq 1 15); do
    if curl -s http://localhost:8000/api/health > /dev/null 2>&1; then
        echo "✅ Backend ready!"
        break
    fi
    if [ $i -eq 15 ]; then
        echo "❌ Backend failed to start. Check backend/.env and Python dependencies."
        kill $BACKEND_PID 2>/dev/null
        exit 1
    fi
    sleep 1
done

# Start Next.js frontend
echo "🎨 Starting Next.js frontend (port 3000)..."
bun run dev &
FRONTEND_PID=$!

echo ""
echo "════════════════════════════════════════════"
echo "  BizMind is running!"
echo "  Frontend: http://localhost:3000"
echo "  Backend:  http://localhost:8000/docs"
echo "════════════════════════════════════════════"
echo ""
echo "Press Ctrl+C to stop both servers"

# Handle cleanup
cleanup() {
    echo ""
    echo "Shutting down..."
    kill $BACKEND_PID $FRONTEND_PID 2>/dev/null
    wait 2>/dev/null
    echo "Done."
    exit 0
}
trap cleanup SIGINT SIGTERM

# Keep script running
wait