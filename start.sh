#!/bin/bash
# BizMind - Start both backend and frontend servers
# Usage: ./start.sh

set -e

echo "🚀 Starting BizMind..."

# Start Python backend
echo "📦 Starting Python backend (port 8000)..."
cd backend
PYTHONPATH=$(pwd) python3 -m uvicorn main:app --host 0.0.0.0 --port 8000 --reload &
BACKEND_PID=$!
cd ..

# Wait for backend to be ready
echo "⏳ Waiting for backend..."
for i in $(seq 1 10); do
    if curl -s http://localhost:8000/api/health > /dev/null 2>&1; then
        echo "✅ Backend ready!"
        break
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
    echo "Shutting down..."
    kill $BACKEND_PID $FRONTEND_PID 2>/dev/null
    exit 0
}
trap cleanup SIGINT SIGTERM

# Keep script running
wait