import React, { useEffect, useRef, useState } from 'react';
import { createChart } from 'lightweight-charts';

type TimeFrame = '1d' | '1w' | '1m';

interface StockData {
    time: number;
    open: number;
    high: number;
    low: number;
    close: number;
}

interface StockChartProps {
    initialSymbol?: string;
}

interface PullbackDetails {
    startTime: Date;
    endTime: Date;
    highPrice: number;
    lowPrice: number;
    percentageDrop: number;
    durationDays: number;
    recoveryPrice: number | null;
    recoveryTime: Date | null;
}

interface Analysis {
    high: number;
    low: number;
    lastClose: number;
    isPullback: boolean;
    nextLevels: { price: number; level: number }[];
    potentialPeak: number | null;
    currentRetracement: number | null;
    timeFrame: TimeFrame;
    lastPullbackDepth: number | null;
    projectedTargets: {
        conservative: number;
        moderate: number;
        aggressive: number;
    } | null;
    pullbackDetails: PullbackDetails | null;
    trendDescription: string;
}

const FIBONACCI_LEVELS = [0.236, 0.382, 0.5, 0.618, 0.786];

const StockChart: React.FC<StockChartProps> = ({ initialSymbol = 'AAPL' }) => {
    const chartContainerRef = useRef<HTMLDivElement>(null);
    const [symbol, setSymbol] = useState<string>(initialSymbol);
    const [timeFrame, setTimeFrame] = useState<TimeFrame>('1d');
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [error, setError] = useState<string | null>(null);
    const [analysis, setAnalysis] = useState<Analysis | null>(null);
    const chartRef = useRef<any>(null);
    const seriesRef = useRef<any>(null);
    const fibLevelsRef = useRef<any[]>([]);

    const calculateFibonacciLevels = (high: number, low: number) => {
        return FIBONACCI_LEVELS.map(level => ({
            price: high - (high - low) * level,
            level
        }));
    };

    const initializeChart = () => {
        if (chartContainerRef.current) {
            if (chartRef.current) {
                chartRef.current.remove();
            }

            const chart = createChart(chartContainerRef.current, {
                width: 800,
                height: 400,
                layout: {
                    backgroundColor: '#ffffff',
                    textColor: '#333',
                },
                grid: {
                    vertLines: { color: '#f0f0f0' },
                    horzLines: { color: '#f0f0f0' },
                },
                rightPriceScale: {
                    borderColor: '#ddd',
                    autoScale: true,
                    scaleMargins: {
                        top: 0.1,
                        bottom: 0.1,
                    },
                },
                timeScale: {
                    timeVisible: true,
                    secondsVisible: false,
                    rightOffset: 0,
                    barSpacing: 12,
                    fixLeftEdge: true,
                    fixRightEdge: true,
                    tickMarkFormatter: (time: number) => {
                        const date = new Date(time * 1000);
                        const hours = date.getHours().toString().padStart(2, '0');
                        const minutes = date.getMinutes().toString().padStart(2, '0');
                        const month = (date.getMonth() + 1).toString().padStart(2, '0');
                        const day = date.getDate().toString().padStart(2, '0');
                        
                        if (timeFrame === '1d') {
                            return `${hours}:${minutes}`;
                        } else {
                            return `${month}/${day}`;
                        }
                    }
                },
                crosshair: {
                    mode: 1
                }
            });

            chartRef.current = chart;
            const candlestickSeries = chart.addCandlestickSeries({
                upColor: '#26a69a',
                downColor: '#ef5350',
                borderVisible: false,
                wickUpColor: '#26a69a',
                wickDownColor: '#ef5350'
            });
            seriesRef.current = candlestickSeries;
        }
    };

    const drawFibonacciLevels = (levels: { price: number; level: number }[], isPullback: boolean) => {
        // Remove old levels
        fibLevelsRef.current.forEach((line: any) => {
            if (seriesRef.current) {
                seriesRef.current.removePriceLine(line);
            }
        });
        fibLevelsRef.current = [];

        // Draw new levels
        levels.forEach(({ price, level }) => {
            if (seriesRef.current) {
                const line = seriesRef.current.createPriceLine({
                    price,
                    color: isPullback ? 'red' : 'green',
                    lineWidth: 2,
                    lineStyle: 2,
                    axisLabelVisible: true,
                    title: `Fib ${level * 100}%`,
                });
                fibLevelsRef.current.push(line);
            }
        });
    };

    // Fetch stock data through our proxy server
    const fetchStockData = async (symbol: string, timeFrame: TimeFrame): Promise<StockData[]> => {
        const interval = timeFrame === '1d' ? '5m' : timeFrame === '1w' ? '60m' : '1d';
        const period = timeFrame === '1d' ? '1d' : timeFrame === '1w' ? '5d' : '1mo';
        
        try {
            const response = await fetch(
                `http://localhost:3001/api/stock/${symbol}?interval=${interval}&period=${period}`
            );
            
            if (!response.ok) {
                throw new Error('Failed to fetch stock data');
            }

            const data = await response.json();
            return data;
        } catch (error) {
            console.error('Error fetching stock data:', error);
            throw error;
        }
    };

    const loadChartData = async () => {
        setError(null);
        setIsLoading(true);
        try {
            const data = await fetchStockData(symbol, timeFrame);
            
            if (seriesRef.current && data.length > 0) {
                seriesRef.current.setData(data);

                // Calculate Fibonacci levels and analysis
                const high = Math.max(...data.map((d: StockData) => d.high));
                const low = Math.min(...data.map((d: StockData) => d.low));
                const lastClose = data[data.length - 1].close;
                const fibLevels = calculateFibonacciLevels(high, low);
                
                // Determine if we're in pullback or extension mode
                const isPullback = lastClose < high;
                const priceRange = high - low;
                const currentRetracement = (high - lastClose) / priceRange;

                // Find the last significant pullback and create detailed analysis
                let lastPullbackDepth = null;
                let projectedTargets = null;
                let pullbackDetails = null;
                let trendDescription = "";

                if (data.length > 2) {
                    let maxPullback = 0;
                    let tempHigh = data[0].high;
                    let pullbackStartIndex = 0;
                    let pullbackEndIndex = 0;
                    let tempHighIndex = 0;
                    
                    // Find the most significant pullback
                    for (let i = 1; i < data.length - 1; i++) {
                        if (data[i].high > tempHigh) {
                            tempHigh = data[i].high;
                            tempHighIndex = i;
                        } else {
                            const pullback = (tempHigh - data[i].low) / tempHigh;
                            if (pullback > maxPullback) {
                                maxPullback = pullback;
                                pullbackStartIndex = tempHighIndex;
                                pullbackEndIndex = i;
                            }
                        }
                    }
                    
                    if (maxPullback > 0) {
                        lastPullbackDepth = maxPullback;
                        
                        // Find recovery point (if any)
                        let recoveryIndex = null;
                        let recoveryPrice = null;
                        for (let i = pullbackEndIndex + 1; i < data.length; i++) {
                            if (data[i].high >= data[pullbackStartIndex].high) {
                                recoveryIndex = i;
                                recoveryPrice = data[i].high;
                                break;
                            }
                        }

                        // Create pullback details
                        pullbackDetails = {
                            startTime: new Date(data[pullbackStartIndex].time * 1000),
                            endTime: new Date(data[pullbackEndIndex].time * 1000),
                            highPrice: data[pullbackStartIndex].high,
                            lowPrice: data[pullbackEndIndex].low,
                            percentageDrop: maxPullback * 100,
                            durationDays: (data[pullbackEndIndex].time - data[pullbackStartIndex].time) / (24 * 60 * 60),
                            recoveryPrice: recoveryPrice,
                            recoveryTime: recoveryIndex ? new Date(data[recoveryIndex].time * 1000) : null
                        };

                        // Generate trend description
                        const formatDate = (date: Date) => date.toLocaleDateString('en-US', { 
                            month: 'short', 
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit'
                        });

                        const getDurationText = (days: number) => {
                            if (days < 1) {
                                const hours = Math.round(days * 24);
                                return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
                            } else {
                                return `${Math.round(days)} ${Math.round(days) === 1 ? 'day' : 'days'}`;
                            }
                        };

                        const formatPrice = (price: number) => `$${price.toFixed(2)}`;
                        const formatPercent = (percent: number) => `${percent.toFixed(1)}%`;

                        if (isPullback) {
                            const duration = getDurationText(pullbackDetails.durationDays);
                            const priceChange = (lastClose - pullbackDetails.lowPrice).toFixed(2);
                            const percentFromLow = ((lastClose - pullbackDetails.lowPrice) / pullbackDetails.lowPrice * 100).toFixed(1);
                            
                            trendDescription = `We are currently observing a significant market correction that began ${formatDate(pullbackDetails.startTime)}. ` +
                                `Over a period of ${duration}, the price has experienced a substantial decline from its peak of ${formatPrice(pullbackDetails.highPrice)}. ` +
                                `The most intense selling pressure was seen on ${formatDate(pullbackDetails.endTime)}, pushing the price down to ${formatPrice(pullbackDetails.lowPrice)}, ` +
                                `marking a ${formatPercent(pullbackDetails.percentageDrop)} decrease from the recent high. ` +
                                `At the current price of ${formatPrice(lastClose)}, the market is ${lastClose < pullbackDetails.lowPrice ? 
                                    `continuing to show weakness, having fallen an additional ${formatPrice(Math.abs(Number(priceChange)))} below the previous low` : 
                                    `attempting to stabilize, trading ${formatPrice(Number(priceChange))} (${percentFromLow}%) above the recent low`}. ` +
                                `Traders should watch for potential support levels to form around these prices.`;
                        } else {
                            const duration = getDurationText(pullbackDetails.durationDays);
                            const daysToRecover = pullbackDetails.recoveryTime ? 
                                (pullbackDetails.recoveryTime.getTime() - pullbackDetails.endTime.getTime()) / (1000 * 60 * 60 * 24) : null;
                            const recoveryDuration = daysToRecover ? getDurationText(daysToRecover) : null;
                            
                            let recoveryText = '';
                            if (pullbackDetails.recoveryTime) {
                                recoveryText = `After ${recoveryDuration} of consolidation and upward movement, the market has fully recovered, ` +
                                    `reaching ${formatPrice(pullbackDetails.recoveryPrice!)} on ${formatDate(pullbackDetails.recoveryTime)}. ` +
                                    `This recovery demonstrates strong buying pressure and potential for further upside.`;
                            } else {
                                const percentToRecover = ((pullbackDetails.highPrice - lastClose) / lastClose * 100).toFixed(1);
                                recoveryText = `The market is showing signs of recovery, currently trading at ${formatPrice(lastClose)}. ` +
                                    `There's still a ${percentToRecover}% move needed to reach the previous high of ${formatPrice(pullbackDetails.highPrice)}. ` +
                                    `The steady climb from the lows suggests accumulation by longer-term investors.`;
                            }
                            
                            trendDescription = `A notable market correction occurred between ${formatDate(pullbackDetails.startTime)} and ${formatDate(pullbackDetails.endTime)}, ` +
                                `lasting ${duration}. During this period, the price declined from ${formatPrice(pullbackDetails.highPrice)} to ${formatPrice(pullbackDetails.lowPrice)}, ` +
                                `representing a ${formatPercent(pullbackDetails.percentageDrop)} retracement. ${recoveryText}`;
                        }
                        
                        projectedTargets = {
                            conservative: lastClose * (1 + maxPullback),
                            moderate: lastClose * (1 + maxPullback * 1.618),
                            aggressive: lastClose * (1 + maxPullback * 2)
                        };
                    } else {
                        trendDescription = "No significant pullback detected in the current timeframe.";
                    }
                }
                
                // Update state with analysis
                setAnalysis({
                    high,
                    low,
                    lastClose,
                    isPullback,
                    nextLevels: fibLevels.filter(level => 
                        isPullback 
                            ? level.price < lastClose // Support levels during pullback
                            : level.price > lastClose // Resistance levels during uptrend
                    ),
                    potentialPeak: isPullback ? null : low + (priceRange * 1.618),
                    currentRetracement: isPullback ? currentRetracement : null,
                    timeFrame,
                    lastPullbackDepth,
                    projectedTargets,
                    pullbackDetails,
                    trendDescription
                });

                // Draw Fibonacci levels
                drawFibonacciLevels(fibLevels, isPullback);
                
                // Draw extension level if in uptrend
                if (!isPullback) {
                    const extensionLevel = low + (priceRange * 1.618);
                    drawFibonacciLevels([{ price: extensionLevel, level: 1.618 }], false);
                }
            }
        } catch (error) {
            console.error('Error fetching data:', error);
            setError('Failed to fetch stock data. Please check the symbol and try again.');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        initializeChart();
        if (symbol.trim()) {
            loadChartData();
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [timeFrame]); // Only re-fetch when timeframe changes, not symbol

    const handleSymbolChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const newSymbol = e.target.value.toUpperCase();
        setSymbol(newSymbol);
    };

    const handleGoClick = () => {
        if (symbol.trim()) {
            loadChartData();
        }
    };

    const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter' && symbol.trim()) {
            handleGoClick();
        }
    };

    const handleRefresh = () => {
        if (symbol.trim()) {
            loadChartData();
        }
    };

    return (
        <div className="stock-chart">
            <div className="chart-controls">
                <div className="symbol-control">
                    <input 
                        type="text" 
                        value={symbol}
                        onChange={handleSymbolChange}
                        onKeyPress={handleKeyPress}
                        placeholder="Enter stock symbol (e.g., AAPL)"
                        className="symbol-input"
                    />
                    <button 
                        className="go-button"
                        onClick={handleGoClick}
                        disabled={!symbol.trim()}
                    >
                        Go
                    </button>
                </div>
                <div className="timeframe-buttons">
                    <button 
                        className={`timeframe-button ${timeFrame === '1d' ? 'active' : ''}`}
                        onClick={() => setTimeFrame('1d')}
                    >
                        1D
                    </button>
                    <button 
                        className={`timeframe-button ${timeFrame === '1w' ? 'active' : ''}`}
                        onClick={() => setTimeFrame('1w')}
                    >
                        1W
                    </button>
                    <button 
                        className={`timeframe-button ${timeFrame === '1m' ? 'active' : ''}`}
                        onClick={() => setTimeFrame('1m')}
                    >
                        1M
                    </button>
                </div>
                <button className="refresh-button" onClick={handleRefresh}>
                    Refresh
                </button>
            </div>
            {error && (
                <div className="error-message">
                    <div>
                        <strong>Error:</strong> {error}
                    </div>
                    <button onClick={handleRefresh}>
                        Retry
                    </button>
                </div>
            )}
            {isLoading && <div className="loading-message">Loading...</div>}
            <div ref={chartContainerRef} className="chart-container" />
            {analysis && (
                <div className="analysis-panel">
                    <h3>Market Analysis - {timeFrame === '1d' ? '1 Day' : timeFrame === '1w' ? '1 Week' : '1 Month'}</h3>
                    
                    <div className="analysis-content">
                        
                        {/* 🌟 NEW: Display the descriptive trendDescription here */}
                        <div className="narrative-content-full">
                            <p className="narrative-text">
                                <strong>Technical Narrative:</strong> {analysis.trendDescription}
                            </p>
                        </div>
                        {/* ---------------------------------------------------- */}

                        <div className="price-stats">
                            <h4>Key Metrics</h4>
                            <p><strong>Period High:</strong> ${analysis.high.toFixed(2)}</p>
                            <p><strong>Period Low:</strong> ${analysis.low.toFixed(2)}</p>
                            <p><strong>Current Price:</strong> ${analysis.lastClose.toFixed(2)}</p>
                            
                            {/* Display a clear level list */}
                            <hr style={{borderTop: '1px solid #eee'}} />
                            <p><strong>{analysis.isPullback ? 'Next Key Support Levels:' : 'Next Key Resistance Levels:'}</strong></p>
                            <ul>
                                {analysis.nextLevels.map(level => (
                                    <li key={level.level} style={{color: analysis.isPullback ? '#ef5350' : '#26a69a'}}>
                                        ${level.price.toFixed(2)} ({'FIB ' + (level.level * 100).toFixed(1)}%)
                                    </li>
                                ))}
                            </ul>

                            {/* Display Projected Targets if available */}
                            {analysis.projectedTargets && (
                                <>
                                <hr style={{borderTop: '1px solid #eee'}} />
                                <h4>Price Targets (Based on Last Pullback):</h4>
                                <p>Conservative: ${analysis.projectedTargets.conservative.toFixed(2)}</p>
                                <p>Moderate: ${analysis.projectedTargets.moderate.toFixed(2)}</p>
                                <p>Aggressive: ${analysis.projectedTargets.aggressive.toFixed(2)}</p>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default StockChart;