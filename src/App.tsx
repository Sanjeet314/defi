import React from 'react';
import './App.css';
import StockChart from './components/StockChart';

const App: React.FC = () => {
  return (
    <div className="App">
      <header className="App-header">
        <h1>Real-time Stock Chart with Fibonacci Retracement</h1>
      </header>
      <main>
        <StockChart />
      </main>
    </div>
  );
}

export default App;
